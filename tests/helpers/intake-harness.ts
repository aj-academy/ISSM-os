/**
 * In-memory harness for the receipt-first intake engine.
 *
 * The fake claim implements the SQL predicate of
 * public.admissions_intake_claim_receipt independently, and the fake finalize
 * / checkpoint apply the same (result, attempt_number) fence as the Supabase
 * store, so behavioural tests also cross-check the TS policy against the DB.
 */
import {
  createAdmissionIntakeEngine,
  type IntakeReceiptRecord,
  type IntakeStore,
  type NewIntakeReceipt,
  type ProgrammeResolution,
  type ResolveAndCreateInput,
  type ResolveAndCreateOutcome,
} from "@/server/services/admissions/intake/engine";
import type { AdmissionLeadIntakePayload } from "@/types/admissions";

export const INST = "11111111-1111-4111-8111-111111111111";
export const OTHER_INST = "44444444-4444-4444-8444-444444444444";
export const INTEGRATION = "22222222-2222-4222-8222-222222222222";
export const COUNSELLOR = "33333333-3333-4333-8333-333333333333";
export const OTHER_COUNSELLOR = "55555555-5555-4555-8555-555555555555";

const TERMINAL = ["PROCESSING", "CREATED", "DUPLICATE", "AMBIGUOUS_DUPLICATE", "TEST_EVENT", "SUCCESS_BATCH"];
const AUTO_RETRY = ["FAILED", "PROVIDER_ERROR", "RATE_LIMITED"];

export type FakeLead = {
  id: string;
  institution_id: string;
  mobile: string;
  email: string | null;
  external_provider: string | null;
  external_lead_id: string | null;
  external_form_or_campaign: string | null;
  source: string;
  assigned_to_user_id: string | null;
  programme_id: string | null;
  admission_program_offering_id: string | null;
};

export function createIntakeHarness(options: { now?: () => Date } = {}) {
  let clock = options.now ?? (() => new Date("2026-09-27T10:00:00.000Z"));
  const receipts = new Map<string, IntakeReceiptRecord>();
  const leads: FakeLead[] = [];
  const timeline: Array<{ leadId: string; eventType: string }> = [];
  const assignments: Array<{ leadId: string; assignee: string; kind: "AUTO" | "CRM" }> = [];
  const counters: Array<{ outcome: string | null; received: number; created: number }> = [];
  const warnings: string[] = [];
  const faults = {
    finalizeFailures: 0,
    checkpointFailures: 0,
    resolveFailures: 0,
    timelineFailures: 0,
    programme: { ok: true, programmeId: null, offeringId: null } as ProgrammeResolution,
  };
  let seq = 0;

  const store: IntakeStore = {
    async insertReceiptIfAbsent(input: NewIntakeReceipt) {
      for (const existing of receipts.values()) {
        if (
          existing.institution_id === input.institutionId &&
          existing.provider === input.provider &&
          existing.idempotency_key === input.idempotencyKey
        ) {
          return { receipt: { ...existing }, inserted: false };
        }
      }
      seq += 1;
      const receipt: IntakeReceiptRecord = {
        id: `evt-${seq}`,
        institution_id: input.institutionId,
        integration_id: input.integrationId,
        provider: input.provider,
        idempotency_key: input.idempotencyKey,
        external_lead_id: input.externalLeadId,
        result: "RECEIVED",
        error_category: null,
        error_summary: null,
        lead_id: null,
        existing_lead_id: null,
        source: null,
        assignment_mode: null,
        assigned_to_user_id: null,
        attempt_number: 0,
        retry_eligible: false,
        needs_review: false,
        last_attempt_at: null,
        received_at: input.receivedAt,
        form_or_campaign: input.formOrCampaign,
        receipt_ref: input.receiptRef,
        safe_retry_payload: input.safeRetryPayload ?? {},
        is_test: input.isTest,
      };
      receipts.set(receipt.id, receipt);
      return { receipt: { ...receipt }, inserted: true };
    },
    async getReceipt(institutionId, eventId) {
      const r = receipts.get(eventId);
      return r && r.institution_id === institutionId ? { ...r } : null;
    },
    async claimReceipt(institutionId, eventId, { maxAttempts, staleSeconds }) {
      const e = receipts.get(eventId);
      if (!e || e.institution_id !== institutionId) return null;
      const nowMs = clock().getTime();
      const staleMs = Math.max(staleSeconds ?? 600, 60) * 1000;
      const eligible =
        e.result === "RECEIVED" ||
        (e.retry_eligible &&
          !TERMINAL.includes(e.result) &&
          (maxAttempts === null || AUTO_RETRY.includes(e.result))) ||
        (e.result === "PROCESSING" &&
          e.last_attempt_at !== null &&
          Date.parse(e.last_attempt_at) < nowMs - staleMs);
      const underCap =
        maxAttempts === null || (e.attempt_number < maxAttempts && e.result !== "PERMANENT_FAILURE");
      if (!eligible || !underCap) return null;
      e.result = "PROCESSING";
      e.attempt_number += 1;
      e.last_attempt_at = clock().toISOString();
      return { ...e };
    },
    async finalizeReceipt(institutionId, eventId, patch, fence) {
      if (faults.finalizeFailures > 0) {
        faults.finalizeFailures -= 1;
        throw new Error("connection reset");
      }
      const e = receipts.get(eventId);
      if (!e || e.institution_id !== institutionId) return false;
      if (e.result !== fence.result || e.attempt_number !== fence.attemptNumber) return false;
      Object.assign(e, {
        result: patch.result,
        error_category: patch.errorCategory,
        error_summary: patch.errorSummary,
        lead_id: patch.leadId,
        existing_lead_id: patch.existingLeadId,
        source: patch.source,
        assignment_mode: patch.assignmentMode,
        assigned_to_user_id: patch.assignedToUserId,
        needs_review: patch.needsReview,
        retry_eligible: patch.retryEligible,
        safe_retry_payload: patch.safeRetryPayload,
      });
      return true;
    },
    async recordLeadCheckpoint(institutionId, eventId, leadId, fence) {
      if (faults.checkpointFailures > 0) {
        faults.checkpointFailures -= 1;
        throw new Error("connection reset");
      }
      const e = receipts.get(eventId);
      if (!e || e.institution_id !== institutionId) return false;
      if (e.result !== fence.result || e.attempt_number !== fence.attemptNumber) return false;
      e.lead_id = leadId;
      return true;
    },
    async hasCreatedReceiptForLead(institutionId, leadId) {
      return [...receipts.values()].some(
        (r) => r.institution_id === institutionId && r.lead_id === leadId && r.result === "CREATED",
      );
    },
    async enrichReceiptAttribution(institutionId, eventId, patch, fence) {
      const e = receipts.get(eventId);
      if (!e || e.institution_id !== institutionId) return false;
      if (e.result !== fence.result || e.attempt_number !== fence.attemptNumber) return false;
      e.receipt_ref = { ...(e.receipt_ref ?? {}), ...(patch.receiptRef ?? {}) };
      if (patch.formOrCampaign !== undefined && patch.formOrCampaign !== null && patch.formOrCampaign !== "") {
        e.form_or_campaign = patch.formOrCampaign;
      }
      return true;
    },
  };

  /** Mirrors the institution-scoped dedupe of resolve_and_create_lead. */
  async function resolveAndCreateLead(input: ResolveAndCreateInput): Promise<ResolveAndCreateOutcome> {
    if (faults.resolveFailures > 0) {
      faults.resolveFailures -= 1;
      throw new Error("temporary database error");
    }
    const scoped = leads.filter((l) => l.institution_id === input.institutionId);
    if (input.externalLeadId) {
      const byExternal = scoped.find(
        (l) => l.external_provider === input.externalProvider && l.external_lead_id === input.externalLeadId,
      );
      if (byExternal) {
        return { outcome: "DUPLICATE", reason: "DUPLICATE_EXTERNAL_LEAD_ID", existingLeadId: byExternal.id };
      }
    }
    const byMobile = scoped.find((l) => l.mobile === input.mobile);
    const byEmail = input.email ? scoped.find((l) => l.email === input.email) : undefined;
    if (byMobile && byEmail && byMobile.id !== byEmail.id) {
      return {
        outcome: "AMBIGUOUS_DUPLICATE",
        reason: "AMBIGUOUS_MOBILE_EMAIL_CONFLICT",
        existingLeadId: byMobile.id,
        emailMatchLeadId: byEmail.id,
      };
    }
    if (byMobile) return { outcome: "DUPLICATE", reason: "DUPLICATE_MOBILE", existingLeadId: byMobile.id };
    if (byEmail) return { outcome: "DUPLICATE", reason: "DUPLICATE_EMAIL", existingLeadId: byEmail.id };
    const lead: FakeLead = {
      id: `lead-${leads.length + 1}`,
      institution_id: input.institutionId,
      mobile: input.mobile,
      email: input.email,
      external_provider: input.externalLeadId ? input.externalProvider : null,
      external_lead_id: input.externalLeadId,
      external_form_or_campaign: input.formOrCampaign,
      source: input.source,
      assigned_to_user_id: null,
      programme_id: input.programmeId,
      admission_program_offering_id: input.offeringId,
    };
    leads.push(lead);
    return { outcome: "CREATED", lead };
  }

  const engine = createAdmissionIntakeEngine({
    store,
    now: () => clock(),
    leads: {
      async resolveProgramme() {
        return faults.programme;
      },
      resolveAndCreateLead,
      async getLead(institutionId, leadId) {
        const lead = leads.find((l) => l.id === leadId && l.institution_id === institutionId);
        return lead ? { ...lead } : null;
      },
    },
    assignment: {
      async resolveAssignee() {
        return { assigneeUserId: COUNSELLOR, mode: "ROUND_ROBIN", fromPreferred: false };
      },
      /** Mirrors admissions_intake_assign_lead_once: only while unassigned. */
      async assignOnce({ institutionId, leadId, assigneeUserId }) {
        const lead = leads.find((l) => l.id === leadId && l.institution_id === institutionId);
        if (!lead || lead.assigned_to_user_id) return false;
        lead.assigned_to_user_id = assigneeUserId;
        assignments.push({ leadId, assignee: assigneeUserId, kind: "AUTO" });
        return true;
      },
    },
    effects: {
      async bumpCounters(delta) {
        counters.push({ outcome: delta.outcome, received: delta.received, created: delta.created });
      },
      async recordTimeline(_inst, leadId, eventType) {
        if (faults.timelineFailures > 0) {
          faults.timelineFailures -= 1;
          throw new Error("network");
        }
        timeline.push({ leadId, eventType });
      },
      warn(message) {
        warnings.push(message);
      },
    },
  });

  return {
    engine,
    store,
    receipts,
    leads,
    timeline,
    assignments,
    counters,
    warnings,
    faults,
    setClock(next: () => Date) {
      clock = next;
    },
    /** A counsellor reassigning from the CRM (not the intake path). */
    crmReassign(leadId: string, assignee: string) {
      const lead = leads.find((l) => l.id === leadId);
      if (!lead) throw new Error("lead not found");
      lead.assigned_to_user_id = assignee;
      assignments.push({ leadId, assignee, kind: "CRM" });
    },
  };
}

export type IntakeHarness = ReturnType<typeof createIntakeHarness>;

export function intakePayload(overrides: Partial<AdmissionLeadIntakePayload> = {}): AdmissionLeadIntakePayload {
  return {
    institutionId: INST,
    provider: "META_LEAD_ADS",
    integrationId: INTEGRATION,
    idempotencyKey: "meta:LG-1",
    externalLeadId: "LG-1",
    formOrCampaign: "Form A",
    source: "META_LEAD_ADS",
    firstName: "Riya",
    lastName: "Shah",
    mobile: "+91 98765 43210",
    email: "Riya@Example.com",
    ...overrides,
  };
}

/** Mirrors the Meta webhook: a reference-only receipt is persisted before any Graph fetch. */
export async function recordMetaReceipt(h: IntakeHarness, leadgenId = "LG-1", institutionId = INST) {
  const { receipt } = await h.engine.recordReceipt({
    institutionId,
    provider: "META_LEAD_ADS",
    integrationId: INTEGRATION,
    idempotencyKey: `meta:${leadgenId}`,
    externalLeadId: leadgenId,
    formOrCampaign: null,
    receivedAt: "2026-09-27T10:00:00.000Z",
    receiptRef: { leadgen_id: leadgenId, page_id: "PAGE-1" },
    isTest: false,
  });
  return receipt;
}
