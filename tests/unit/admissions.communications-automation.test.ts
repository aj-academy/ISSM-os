/**
 * Admissions communications automation foundation: migration objects,
 * idempotency keys, retry categories, worker cron auth, no secrets in client
 * components, and stale import recovery RPC.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMISSION_COMMUNICATION_CHANNELS,
  ADMISSION_COMMUNICATION_JOB_STATUSES,
  ADMISSION_DOMAIN_EVENT_AGGREGATE_TYPES,
  ADMISSION_DOMAIN_EVENT_TYPES,
  ADMISSION_IMPORT_STALE_MINUTES,
  communicationJobIdempotencyKey,
  communicationRetryDelaySeconds,
  isPermanentCommunicationFailure,
  isRetryableCommunicationFailure,
  renderTemplate,
  safeCommunicationErrorMessage,
} from "@/lib/admissions/domain-event-policy";

vi.mock("server-only", () => ({}));

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8").replace(/\r\n/g, "\n");
}

const SQL = read("supabase/migrations/20260927180000_admissions_communications_automation.sql");
const OUTBOX_SQL = read("supabase/migrations/20260927120000_admissions_lead_tracker_reliability.sql");

describe("communications migration contract", () => {
  it("expands domain event type and aggregate CHECKs to match TS policy", () => {
    const types = SQL.match(/admission_domain_events_type_check check \(\s*event_type in \(([^)]*)\)/)?.[1] ?? "";
    expect(types.split(",").map((s) => s.trim().replace(/'/g, "")).sort()).toEqual(
      [...ADMISSION_DOMAIN_EVENT_TYPES].sort(),
    );
    const aggregates =
      SQL.match(/admission_domain_events_aggregate_check check \(\s*aggregate_type in \(([^)]*)\)/)?.[1] ?? "";
    expect(aggregates.split(",").map((s) => s.trim().replace(/'/g, "")).sort()).toEqual(
      [...ADMISSION_DOMAIN_EVENT_AGGREGATE_TYPES].sort(),
    );
  });

  it("creates communication tables with RLS, FORCE RLS, and secrets revoked from clients", () => {
    for (const table of [
      "admission_automation_rules",
      "admission_communication_templates",
      "admission_communication_channels",
      "admission_communication_channel_secrets",
      "admission_communication_jobs",
      "admission_communication_attempts",
      "admission_communication_reminders",
    ]) {
      expect(SQL).toContain(`create table if not exists public.${table}`);
      expect(SQL).toContain(`alter table public.${table} enable row level security`);
      expect(SQL).toContain(`alter table public.${table} force row level security`);
    }
    expect(SQL).toContain(
      "revoke all on table public.admission_communication_channel_secrets from public, anon, authenticated;",
    );
    expect(SQL).not.toMatch(/grant (select|insert|update|all)[^;]*admission_communication_channel_secrets/);
  });

  it("defines claim/complete/fail job RPCs and stale import RPC as service-role only", () => {
    for (const signature of [
      "admissions_claim_communication_jobs(integer, integer, integer)",
      "admissions_complete_communication_job(uuid, uuid, text, boolean)",
      "admissions_fail_communication_job(uuid, uuid, boolean, text, text, integer)",
      "admissions_mark_stale_import_batches(integer)",
    ]) {
      expect(SQL).toContain(`revoke all on function public.${signature}\n  from public, anon, authenticated;`);
    }
    expect(SQL).toContain("for update skip locked");
    expect(SQL).toContain("failure_message = 'STALE_IMPORTING'");
    expect(SQL).toContain("p_stale_minutes integer default 30");
    expect(ADMISSION_IMPORT_STALE_MINUTES).toBe(30);
  });

  it("emits domain events for documents, eligibility, assessments, interviews, selection, offers, confirmations, handovers", () => {
    for (const name of [
      "admission_application_documents_emit_domain_events",
      "admission_eligibility_reviews_emit_domain_events",
      "admission_assessment_attempts_emit_domain_events",
      "admission_interviews_emit_domain_events",
      "admission_selection_decisions_emit_domain_events",
      "admission_offers_emit_domain_events",
      "admission_confirmations_emit_domain_events",
      "admission_student_handovers_emit_domain_events",
    ]) {
      expect(SQL).toContain(`create or replace function public.${name}()`);
    }
    expect(SQL).toContain("'DOCUMENT_VERIFIED'");
    expect(SQL).toContain("'ELIGIBILITY_DECIDED'");
    expect(SQL).toContain("'ASSESSMENT_PASSED'");
    expect(SQL).toContain("'INTERVIEW_RESCHEDULED'");
    expect(SQL).toContain("'SELECTION_SELECTED'");
    expect(SQL).toContain("'OFFER_REISSUED'");
    expect(SQL).toContain("'ADMISSION_CONFIRMED'");
    expect(SQL).toContain("'STUDENT_HANDOVER_COMPLETED'");
  });

  it("indexes the job queue, lead/application history, and due reminders", () => {
    expect(SQL).toContain("admission_communication_jobs_pending_idx");
    expect(SQL).toContain("admission_communication_jobs_lead_idx");
    expect(SQL).toContain("admission_communication_jobs_application_idx");
    expect(SQL).toContain("admission_communication_reminders_due_idx");
  });
});

describe("communications policy helpers", () => {
  it("builds deterministic idempotency keys without secrets", () => {
    expect(
      communicationJobIdempotencyKey({
        domainEventId: "evt-1",
        ruleId: "rule-1",
        channel: "EMAIL",
        recipientKey: "lead:abc:email",
      }),
    ).toBe("evt-1:rule-1:EMAIL:lead:abc:email");
  });

  it("classifies retryable vs permanent failure categories", () => {
    expect(isRetryableCommunicationFailure("PROVIDER_ERROR")).toBe(true);
    expect(isRetryableCommunicationFailure("RATE_LIMITED")).toBe(true);
    expect(isPermanentCommunicationFailure("AUTH_ERROR")).toBe(true);
    expect(isPermanentCommunicationFailure("CONFIG_ERROR")).toBe(true);
    expect(communicationRetryDelaySeconds(1)).toBe(60);
    expect(communicationRetryDelaySeconds(8)).toBe(3600);
    expect(ADMISSION_COMMUNICATION_CHANNELS).toEqual(["WHATSAPP", "EMAIL"]);
    expect(ADMISSION_COMMUNICATION_JOB_STATUSES).toContain("DELIVERED");
  });

  it("renders templates with allowlisted variables only (no eval)", () => {
    expect(renderTemplate("Hello {{lead_name}} — {{unknown}}", { lead_name: "Asha" })).toBe(
      "Hello Asha — {{unknown}}",
    );
    expect(safeCommunicationErrorMessage("token=abc bearer xyz")).toMatch(/\[redacted\]/i);
  });
});

describe("communications workers cron auth", () => {
  const SECRET = "unit-test-cron-secret-value-0001";
  const domainUrl = "http://localhost/api/internal/admissions-domain-event-worker";
  const commUrl = "http://localhost/api/internal/admissions-communication-worker";

  const processDomainEventBatch = vi.fn();
  const processClaimedJobs = vi.fn();

  beforeEach(() => {
    processDomainEventBatch.mockReset();
    processClaimedJobs.mockReset();
    processDomainEventBatch.mockResolvedValue({
      claimed: 0,
      processed: 0,
      failed: 0,
      skipped: 0,
      jobsCreated: 0,
      remindersFired: 0,
      staleImportsMarked: 0,
    });
    processClaimedJobs.mockResolvedValue({ claimed: 0, sent: 0, failed: 0, skipped: 0 });
    vi.stubEnv("CRON_SECRET", SECRET);
    vi.doMock("@/server/services/admissions/communications/domain-event-worker", () => ({
      processDomainEventBatch: (...args: unknown[]) => processDomainEventBatch(...args),
    }));
    vi.doMock("@/server/services/admissions/communications/worker", () => ({
      processClaimedJobs: (...args: unknown[]) => processClaimedJobs(...args),
    }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("rejects unauthorized domain-event worker calls", async () => {
    const { POST } = await import("@/app/api/internal/admissions-domain-event-worker/route");
    const res = await POST(new Request(domainUrl, { method: "POST" }));
    expect(res.status).toBe(401);
  });

  it("rejects unauthorized communication worker calls", async () => {
    const { POST } = await import("@/app/api/internal/admissions-communication-worker/route");
    const res = await POST(new Request(commUrl, { method: "POST" }));
    expect(res.status).toBe(401);
  });

  it("runs domain-event worker with correct bearer", async () => {
    vi.resetModules();
    vi.doMock("server-only", () => ({}));
    vi.doMock("@/server/services/admissions/communications/domain-event-worker", () => ({
      processDomainEventBatch: (...args: unknown[]) => processDomainEventBatch(...args),
    }));
    vi.stubEnv("CRON_SECRET", SECRET);
    const { POST } = await import("@/app/api/internal/admissions-domain-event-worker/route");
    const res = await POST(
      new Request(domainUrl, { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }),
    );
    expect(res.status).toBe(200);
    expect(processDomainEventBatch).toHaveBeenCalled();
  });

  it("runs communication worker with correct bearer", async () => {
    vi.resetModules();
    vi.doMock("server-only", () => ({}));
    vi.doMock("@/server/services/admissions/communications/worker", () => ({
      processClaimedJobs: (...args: unknown[]) => processClaimedJobs(...args),
    }));
    vi.stubEnv("CRON_SECRET", SECRET);
    const { POST } = await import("@/app/api/internal/admissions-communication-worker/route");
    const res = await POST(
      new Request(commUrl, { method: "POST", headers: { authorization: `Bearer ${SECRET}` } }),
    );
    expect(res.status).toBe(200);
    expect(processClaimedJobs).toHaveBeenCalled();
  });
});

describe("client components never expose secrets", () => {
  it("channels and templates UI avoid secret reads / token dumps", () => {
    const channels = read("src/components/admissions/automation/channels-workspace.tsx");
    const templates = read("src/components/admissions/automation/templates-workspace.tsx");
    const history = read("src/components/admissions/automation/communications-history.tsx");
    expect(channels).toContain('type="password"');
    expect(channels).toContain("secret_access_token");
    expect(channels).not.toContain("loadCommunicationChannelSecrets");
    expect(channels).not.toContain("decryptSecretPayload");
    expect(templates).not.toContain("access_token");
    expect(history).not.toContain("secret");
    expect(history).not.toContain("recipient_address");
    expect(history).toContain("recipient_address_redacted");
  });

  it("whatsapp webhook does not echo secrets", () => {
    const route = read("src/app/api/webhooks/admissions/whatsapp/[institutionId]/route.ts");
    expect(route).toContain("verifyWhatsAppWebhookChallenge");
    expect(route).toContain('return NextResponse.json({ ok: true })');
    expect(route).not.toContain("access_token");
    expect(route).not.toMatch(/json\(\{[^}]*secret/);
  });
});

describe("stale import recovery wiring", () => {
  it("domain worker marks stale imports and import-recovery resumes via confirmLeadImport", () => {
    const worker = read("src/server/services/admissions/communications/domain-event-worker.ts");
    const recovery = read("src/server/services/admissions/communications/import-recovery.ts");
    const batchUi = read("src/components/admissions/lead-import-batch-detail.tsx");
    expect(worker).toContain("markStaleImportBatches");
    expect(recovery).toContain("admissions_mark_stale_import_batches");
    expect(recovery).toContain("STALE_IMPORTING");
    expect(recovery).toContain("confirmLeadImport");
    expect(batchUi).toContain("resumeStaleImportBatchAction");
    expect(batchUi).toContain("Resume stale import");
  });

  it("outbox foundation SQL still exists alongside the expansion migration", () => {
    expect(OUTBOX_SQL).toContain("admissions_claim_domain_events");
    expect(SQL).toContain("drop constraint if exists admission_domain_events_type_check");
  });
});
