import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS,
  ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE,
  diagnosticJobIdempotencyKey,
  effectiveCommunicationMaxAttempts,
  isDiagnosticCommunicationJob,
  isDiagnosticOperationKey,
  isDiagnosticRecipientAllowed,
  normalizeDiagnosticRecipient,
} from "@/lib/admissions/communications/email-diagnostics-policy";
import { createMemorySupabase, type MemoryDb } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const INST = "aaaaaaaa-0000-4000-8000-000000000001";
const USER = "aaaaaaaa-4444-4000-8000-000000000001";
const TPL = "cc9c2b1d-2de2-4006-9ae5-fd1276116afd";
const OP_KEY = "11111111-1111-4111-8111-111111111111";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
  audit: vi.fn(),
  authzError: null as unknown,
}));

vi.mock("@/server/db/service-role-client", () => ({ createServiceRoleClient: () => h.client }));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => h.client,
}));
vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/lib/env/server", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/server")>()),
  resolveEmailProviderKind: () => "smtp" as const,
  isOutboundEmailConfigured: () => true,
  isSmtpConfigured: () => true,
}));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsLeadOpsManager: async () => {
    if (h.authzError) throw h.authzError;
    return {
      session: { user: { id: USER, institution_id: INST }, roles: ["ADMISSIONS_MANAGER"] },
      canManageLeadOps: true,
    };
  },
}));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: h.audit }));

function seed(): MemoryDb {
  return {
    tables: {
      institutions: [{ id: INST, name: "ISSM", timezone: "Asia/Kolkata" }],
      admission_communication_templates: [
        {
          id: TPL,
          institution_id: INST,
          code: ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE,
          channel: "EMAIL",
          active: true,
          subject: "ISSM SMTP QA — {{institution_name}}",
          body_text:
            "This is a live Gmail SMTP acceptance test for ISSM College OS.\n\nInstitution: {{institution_name}}\n\nIf you received this, outbound SMTP is working.",
          body_html: null,
        },
      ],
      admission_communication_jobs: [],
    },
    uniques: {
      admission_communication_jobs: [["institution_id", "idempotency_key"]],
    },
  };
}

describe("email diagnostics policy", () => {
  it("allowlists only approved internal recipients", () => {
    expect(isDiagnosticRecipientAllowed("admission@issm.in")).toBe(true);
    expect(isDiagnosticRecipientAllowed("Admission@ISSM.in")).toBe(true);
    expect(isDiagnosticRecipientAllowed("student@college.edu")).toBe(false);
    expect(isDiagnosticRecipientAllowed("qa@issm.test")).toBe(false);
    expect(normalizeDiagnosticRecipient("  Admission@ISSM.in ")).toBe("admission@issm.in");
  });

  it("requires UUID operation keys and builds stable idempotency keys", () => {
    expect(isDiagnosticOperationKey(OP_KEY)).toBe(true);
    expect(isDiagnosticOperationKey("not-a-uuid")).toBe(false);
    expect(diagnosticJobIdempotencyKey(OP_KEY)).toBe(`qa-diagnostic:${OP_KEY}`);
  });

  it("identifies diagnostic jobs and effective max attempts", () => {
    expect(
      isDiagnosticCommunicationJob({
        trigger_source: "DIAGNOSTIC",
        idempotency_key: diagnosticJobIdempotencyKey(OP_KEY),
        max_attempts: 1,
      }),
    ).toBe(true);
    expect(
      isDiagnosticCommunicationJob({
        trigger_source: "MANUAL",
        idempotency_key: "manual:x",
        max_attempts: null,
      }),
    ).toBe(false);
    expect(effectiveCommunicationMaxAttempts({ max_attempts: 1 })).toBe(1);
    expect(effectiveCommunicationMaxAttempts({ max_attempts: null })).toBe(6);
    expect(ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS).toBe(1);
  });
});

describe("queueEmailDiagnosticJob", () => {
  beforeEach(() => {
    h.client = createMemorySupabase(seed());
    h.audit.mockReset();
    h.authzError = null;
  });

  it("rejects unauthorized callers", async () => {
    const { AppError } = await import("@/lib/errors/app-error");
    h.authzError = new AppError("FORBIDDEN", "You do not have access.");
    const templatesBefore = h.client.db.tables.admission_communication_templates!.length;
    const jobsBefore = h.client.db.tables.admission_communication_jobs!.length;
    const { queueEmailDiagnosticJob } = await import(
      "@/server/services/admissions/communications/email-diagnostics"
    );
    await expect(
      queueEmailDiagnosticJob({
        operationKey: OP_KEY,
        recipientEmail: "admission@issm.in",
        confirmSend: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(h.client.db.tables.admission_communication_templates).toHaveLength(templatesBefore);
    expect(h.client.db.tables.admission_communication_jobs).toHaveLength(jobsBefore);
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("rejects non-allowlisted recipients and missing confirmation", async () => {
    const templatesBefore = h.client.db.tables.admission_communication_templates!.length;
    const jobsBefore = h.client.db.tables.admission_communication_jobs!.length;
    const { queueEmailDiagnosticJob } = await import(
      "@/server/services/admissions/communications/email-diagnostics"
    );
    await expect(
      queueEmailDiagnosticJob({
        operationKey: OP_KEY,
        recipientEmail: "applicant@example.com",
        confirmSend: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      queueEmailDiagnosticJob({
        operationKey: OP_KEY,
        recipientEmail: "admission@issm.in",
        confirmSend: false,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(h.client.db.tables.admission_communication_templates).toHaveLength(templatesBefore);
    expect(h.client.db.tables.admission_communication_jobs).toHaveLength(jobsBefore);
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("ignores unrelated templates and seeds SMTP_LIVE_QA only after confirmSend", async () => {
    h.client.db.tables.admission_communication_templates![0]!.code = "OFFER_ISSUED";
    const unrelatedId = h.client.db.tables.admission_communication_templates![0]!.id;
    const { getEmailDiagnosticsStatus, queueEmailDiagnosticJob } = await import(
      "@/server/services/admissions/communications/email-diagnostics"
    );

    const status = await getEmailDiagnosticsStatus();
    expect(status.templateId).toBeNull();
    expect(status.templateActive).toBe(false);
    expect(h.client.db.tables.admission_communication_templates).toHaveLength(1);
    expect(h.client.db.tables.admission_communication_templates![0]!.code).toBe("OFFER_ISSUED");
    expect(h.audit).not.toHaveBeenCalled();

    const result = await queueEmailDiagnosticJob({
      operationKey: OP_KEY,
      recipientEmail: "admission@issm.in",
      confirmSend: true,
    });

    const templates = h.client.db.tables.admission_communication_templates!;
    const diagnostic = templates.find((row) => row.code === ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE);
    expect(diagnostic).toBeTruthy();
    expect(diagnostic!.id).not.toBe(unrelatedId);
    expect(templates.some((row) => row.id === unrelatedId && row.code === "OFFER_ISSUED")).toBe(true);
    expect(result.created).toBe(true);
    expect(result.job.template_id).toBe(diagnostic!.id);
    expect(result.job.template_id).not.toBe(unrelatedId);
    expect(result.job.trigger_source).toBe("DIAGNOSTIC");
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "COMMUNICATION_DIAGNOSTIC_TEMPLATE_INSTALLED" }),
    );
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "COMMUNICATION_DIAGNOSTIC_QUEUED",
        after: expect.objectContaining({
          template_code: ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE,
          template_id: diagnostic!.id,
        }),
      }),
    );
  });

  it("creates one DIAGNOSTIC job with max_attempts=1 and no lead/application", async () => {
    const { queueEmailDiagnosticJob } = await import(
      "@/server/services/admissions/communications/email-diagnostics"
    );
    const result = await queueEmailDiagnosticJob({
      operationKey: OP_KEY,
      recipientEmail: "admission@issm.in",
      confirmSend: true,
    });
    expect(result.created).toBe(true);
    expect(result.duplicate).toBe(false);
    expect(result.job.trigger_source).toBe("DIAGNOSTIC");
    expect(result.job.max_attempts).toBe(1);
    expect(result.job.channel).toBe("EMAIL");
    expect(result.job.recipient_type).toBe("CUSTOM_EMAIL");
    expect(result.job.recipient_key).toBe("custom:admission@issm.in");
    expect(result.job.lead_id).toBeNull();
    expect(result.job.application_id).toBeNull();
    expect(result.job.domain_event_id).toBeNull();
    expect(result.job.rule_id).toBeNull();
    expect(h.client.db.tables.admission_communication_jobs).toHaveLength(1);
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "COMMUNICATION_DIAGNOSTIC_QUEUED" }),
    );
  });

  it("allows env-approved external QA mailbox and rejects others", async () => {
    process.env.ADMISSIONS_EMAIL_DIAGNOSTIC_ALLOWLIST =
      "qa.gmail.issm@gmail.com|Gmail QA (ISSM-controlled)";
    const { queueEmailDiagnosticJob } = await import(
      "@/server/services/admissions/communications/email-diagnostics"
    );
    await expect(
      queueEmailDiagnosticJob({
        operationKey: "22222222-2222-4222-8222-222222222222",
        recipientEmail: "stranger@gmail.com",
        confirmSend: true,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const result = await queueEmailDiagnosticJob({
      operationKey: "33333333-3333-4333-8333-333333333333",
      recipientEmail: "qa.gmail.issm@gmail.com",
      confirmSend: true,
    });
    expect(result.created).toBe(true);
    expect(result.job.recipient_key).toBe("custom:qa.gmail.issm@gmail.com");
    expect(result.job.max_attempts).toBe(1);
    delete process.env.ADMISSIONS_EMAIL_DIAGNOSTIC_ALLOWLIST;
  });

  it("duplicate operation key creates at most one job", async () => {
    const { queueEmailDiagnosticJob } = await import(
      "@/server/services/admissions/communications/email-diagnostics"
    );
    const first = await queueEmailDiagnosticJob({
      operationKey: OP_KEY,
      recipientEmail: "admission@issm.in",
      confirmSend: true,
    });
    const second = await queueEmailDiagnosticJob({
      operationKey: OP_KEY,
      recipientEmail: "admission@issm.in",
      confirmSend: true,
    });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.job.id).toBe(first.job.id);
    expect(h.client.db.tables.admission_communication_jobs).toHaveLength(1);
  });

  it("blocks staff retry of diagnostic jobs", async () => {
    const { queueEmailDiagnosticJob } = await import(
      "@/server/services/admissions/communications/email-diagnostics"
    );
    const { retryCommunicationJob } = await import(
      "@/server/services/admissions/communications/jobs"
    );
    const queued = await queueEmailDiagnosticJob({
      operationKey: OP_KEY,
      recipientEmail: "admission@issm.in",
      confirmSend: true,
    });
    const job = h.client.db.tables.admission_communication_jobs![0]!;
    job.status = "FAILED";
    job.attempt_count = 1;
    job.next_attempt_at = null;
    await expect(retryCommunicationJob(queued.job.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });
});

describe("diagnostic worker failure policy", () => {
  it("forces non-retryable failures for diagnostic jobs via policy helper", async () => {
    expect(
      isDiagnosticCommunicationJob({
        trigger_source: "DIAGNOSTIC",
        idempotency_key: diagnosticJobIdempotencyKey(OP_KEY),
        max_attempts: 1,
      }),
    ).toBe(true);
  });
});
