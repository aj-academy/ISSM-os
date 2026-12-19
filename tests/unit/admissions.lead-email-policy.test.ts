import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMISSION_DEFAULT_AUTOMATION_RULES,
  LEAD_CONVERSION_ACKNOWLEDGEMENT_RULE_KEY,
} from "@/lib/admissions/communications/default-automation-rules";
import { ADMISSION_DEFAULT_TEMPLATES } from "@/lib/admissions/communications/default-templates";
import {
  findUnresolvedTemplateVariables,
  renderTemplate,
  type AdmissionDomainEventType,
} from "@/lib/admissions/domain-event-policy";
import { processDomainEvent } from "@/server/services/admissions/communications/automation-engine";
import type { AdmissionDomainEvent } from "@/server/services/admissions/domain-events";
import { createMemorySupabase } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createMemorySupabase>,
  consent: vi.fn(),
}));

vi.mock("@/server/db/service-role-client", () => ({ createServiceRoleClient: () => h.db }));
vi.mock("@/server/services/email/consent-store", () => ({
  assertRecipientMayReceiveEmail: h.consent,
}));
vi.mock("@/server/services/admissions/communications/whatsapp-journeys", () => ({
  cancelWhatsAppJourneysForLifecycleEvent: vi.fn(),
}));

const institutionId = "institution";
const leadId = "lead";
const applicationId = "application";

function event(
  type: AdmissionDomainEventType,
  payload: Record<string, unknown>,
): AdmissionDomainEvent {
  const isLeadEvent = type.startsWith("LEAD_");
  return {
    id: type,
    institution_id: institutionId,
    event_type: type,
    aggregate_type: isLeadEvent ? "ADMISSION_LEAD" : "ADMISSION_APPLICATION",
    aggregate_id: isLeadEvent ? leadId : applicationId,
    event_key: `${type}:${isLeadEvent ? leadId : applicationId}`,
    payload,
    status: "PROCESSING",
    attempt_count: 1,
    last_attempt_at: null,
    next_attempt_at: null,
    claim_token: null,
    last_error_category: null,
    last_error_message: null,
    occurred_at: "2026-12-02T00:00:00Z",
  };
}

function rule(
  id: string,
  type: AdmissionDomainEventType,
  recipientType = "APPLICANT",
  conditions = {},
) {
  return {
    id,
    institution_id: institutionId,
    event_type: type,
    channel: "EMAIL",
    recipient_type: recipientType,
    template_id: `template:${id}`,
    enabled: true,
    conditions,
  };
}

function jobs() {
  return h.db.db.tables.admission_communication_jobs;
}

beforeEach(() => {
  h.consent.mockReset().mockResolvedValue({ ok: true });
  h.db = createMemorySupabase({
    tables: {
      admission_leads: [{ id: leadId, institution_id: institutionId, email: "lead@example.test" }],
      admission_applications: [{ id: applicationId, institution_id: institutionId, applicant_id: "applicant" }],
      admission_applicants: [{ id: "applicant", institution_id: institutionId, email: "applicant@example.test" }],
      users: [{ id: "counsellor", institution_id: institutionId, email: "staff@example.test" }],
      admission_domain_events: [],
      admission_communication_jobs: [],
      admission_automation_rules: [
        rule("legacy-lead-ack", "LEAD_CREATED", "LEAD"),
        rule("legacy-applicant-ack", "LEAD_CREATED"),
        rule("assignment", "LEAD_ASSIGNED", "ASSIGNED_COUNSELLOR"),
        rule("reassignment", "LEAD_REASSIGNED", "ASSIGNED_COUNSELLOR"),
        rule("generic-creation", "APPLICATION_CREATED"),
        rule("conversion", "APPLICATION_CREATED", "APPLICANT", {
          default_rule_key: LEAD_CONVERSION_ACKNOWLEDGEMENT_RULE_KEY,
          converted_from_lead: true,
        }),
        rule("start", "APPLICATION_STARTED"),
        rule("submit", "APPLICATION_SUBMITTED"),
        rule("onboarding", "STUDENT_HANDOVER_COMPLETED"),
      ],
    },
    uniques: { admission_communication_jobs: [["institution_id", "idempotency_key"]] },
  });
});

describe("admissions lead and conversion email policy", () => {
  it.each(["STAFF_MANUAL", "WEBSITE", "COLLEGEDUNIA", "SHIKSHA", "META", "GOOGLE", "MANUAL_IMPORT"])(
    "skips student email on %s lead creation even when a legacy rule is enabled",
    async (source) => {
      const result = await processDomainEvent(event("LEAD_CREATED", { lead_id: leadId, source }));
      expect(result.jobsCreated).toBe(0);
      expect(jobs()).toHaveLength(0);
      expect(h.consent).not.toHaveBeenCalled();
    },
  );

  it("queues one idempotent submission confirmation for converted-lead and website applications across retries and rule changes", async () => {
    const created = event("APPLICATION_CREATED", { lead_id: leadId, converted_from_lead: true });
    h.db.db.tables.admission_domain_events.push(created);
    expect((await processDomainEvent(created)).jobsCreated).toBe(1);
    expect((await processDomainEvent(created)).jobsDuplicate).toBe(1);
    h.db.db.tables.admission_automation_rules.find((row) => row.id === "conversion")!.id = "replacement";
    expect((await processDomainEvent(created)).jobsDuplicate).toBe(1);
    expect((await processDomainEvent(event("APPLICATION_STARTED", {}))).jobsCreated).toBe(0);

    // Converted-lead application submission still sends one transactional confirmation,
    // idempotent per application across retries and rule changes.
    const submitted = event("APPLICATION_SUBMITTED", { lead_id: leadId });
    expect((await processDomainEvent(submitted)).jobsCreated).toBe(1);
    expect((await processDomainEvent(submitted)).jobsDuplicate).toBe(1);
    h.db.db.tables.admission_automation_rules.find((row) => row.id === "submit")!.id = "submit-v2";
    expect((await processDomainEvent(submitted)).jobsDuplicate).toBe(1);

    expect(jobs()).toEqual([
      expect.objectContaining({
        rule_id: "conversion",
        application_id: applicationId,
        lead_id: leadId,
        recipient_key: "applicant:applicant:email",
      }),
      expect.objectContaining({
        rule_id: "submit",
        application_id: applicationId,
        lead_id: leadId,
        recipient_key: "applicant:applicant:email",
        idempotency_key: `application-submitted-confirmation:${applicationId}`,
      }),
    ]);
    expect(h.consent).toHaveBeenCalledWith(expect.objectContaining({
      applicationId,
      leadId,
      messageClass: "TRANSACTIONAL",
    }));
  });

  it("checks consent and preserves other submission, onboarding and staff assignment workflows", async () => {
    h.consent.mockResolvedValueOnce({ ok: false });
    const converted = event("APPLICATION_CREATED", { lead_id: leadId, converted_from_lead: true });
    expect((await processDomainEvent(converted)).jobsCreated).toBe(0);
    for (const type of ["APPLICATION_CREATED", "APPLICATION_SUBMITTED", "STUDENT_HANDOVER_COMPLETED"] as const) {
      expect((await processDomainEvent(event(type, {}))).jobsCreated).toBe(1);
    }
    for (const type of ["LEAD_ASSIGNED", "LEAD_REASSIGNED"] as const) {
      expect((await processDomainEvent(event(type, { lead_id: leadId, new_owner_user_id: "counsellor" }))).jobsCreated).toBe(1);
    }
    expect(jobs()!.map((job) => job.rule_id)).toEqual([
      "generic-creation", "submit", "onboarding", "assignment", "reassignment",
    ]);
  });

  it("renders the application acknowledgement with its number, programme and cycle", () => {
    const rule = ADMISSION_DEFAULT_AUTOMATION_RULES.find(
      (rule) => rule.key === LEAD_CONVERSION_ACKNOWLEDGEMENT_RULE_KEY,
    )!;
    const template = ADMISSION_DEFAULT_TEMPLATES.find((item) => item.code === rule.templateCode)!;
    const vars = {
      applicant_name: "Sample Applicant",
      institution_name: "ISSM",
      application_number: "APP-000001",
      programme_name: "Management",
      cycle_name: "2027",
    };
    expect(findUnresolvedTemplateVariables([template.subject, template.bodyText], vars)).toEqual([]);
    expect(renderTemplate(template.subject, vars)).toContain("APP-000001");
    expect(renderTemplate(template.bodyText, vars)).toContain("Programme: Management");
  });
});
