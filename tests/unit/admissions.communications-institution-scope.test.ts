import { beforeEach, describe, expect, it, vi } from "vitest";
import { LEAD_CONVERSION_ACKNOWLEDGEMENT_RULE_KEY } from "@/lib/admissions/communications/default-automation-rules";
import { ADMISSION_DEFAULT_TEMPLATES } from "@/lib/admissions/communications/default-templates";
import { createMemorySupabase, type MemoryDb } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const INST_A = "aaaaaaaa-0000-4000-8000-000000000001";
const INST_B = "bbbbbbbb-0000-4000-8000-000000000002";
const LEAD_A = "aaaaaaaa-1111-4000-8000-000000000001";
const LEAD_B = "bbbbbbbb-1111-4000-8000-000000000002";
const APP_A = "aaaaaaaa-2222-4000-8000-000000000001";
const APP_B = "bbbbbbbb-2222-4000-8000-000000000002";
const APPLICANT_A = "aaaaaaaa-3333-4000-8000-000000000001";
const APPLICANT_B = "bbbbbbbb-3333-4000-8000-000000000002";
const USER_A = "aaaaaaaa-4444-4000-8000-000000000001";
const USER_B = "bbbbbbbb-4444-4000-8000-000000000002";
const TPL_A = "aaaaaaaa-5555-4000-8000-000000000001";
const OFFERING_B = "bbbbbbbb-6666-4000-8000-000000000002";
const EVENT_B = "bbbbbbbb-7777-4000-8000-000000000002";
const GUESSED = "12345678-9abc-4def-8123-456789abcdef";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
  claimQueue: [] as Array<Record<string, unknown>>,
  completed: [] as Array<Record<string, unknown>>,
  failed: [] as Array<Record<string, unknown>>,
  sendEmail: vi.fn(),
  sendWhatsApp: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/server/db/service-role-client", () => ({ createServiceRoleClient: () => h.client }));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => h.client,
}));
vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsLeadOpsManager: async () => ({
    session: { user: { id: USER_A, institution_id: INST_A }, roles: ["ADMISSIONS_MANAGER"] },
  }),
}));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: h.audit }));
vi.mock("@/server/services/admissions/communications/email-adapter", () => ({
  sendCommunicationEmail: h.sendEmail,
}));
vi.mock("@/server/services/admissions/communications/whatsapp", () => ({
  sendWhatsAppTemplate: h.sendWhatsApp,
}));

function seed(): MemoryDb {
  return {
    tables: {
      institutions: [
        { id: INST_A, name: "Institute A", timezone: "Asia/Kolkata" },
        { id: INST_B, name: "Institute B", timezone: "Asia/Kolkata" },
      ],
      admission_leads: [
        {
          id: LEAD_A,
          institution_id: INST_A,
          first_name: "Asha",
          last_name: "Rao",
          mobile: "+919800000001",
          email: "asha@a.test",
          assigned_to_user_id: USER_A,
          programme_id: null,
        },
        {
          id: LEAD_B,
          institution_id: INST_B,
          first_name: "Bina",
          last_name: "Das",
          mobile: "+919800000002",
          email: "bina@b.test",
          assigned_to_user_id: USER_B,
          programme_id: null,
        },
      ],
      admission_applications: [
        {
          id: APP_A,
          institution_id: INST_A,
          applicant_id: APPLICANT_A,
          application_number: "APP-A-1",
          admission_program_offering_id: OFFERING_B,
        },
        {
          id: APP_B,
          institution_id: INST_B,
          applicant_id: APPLICANT_B,
          application_number: "APP-B-1",
          admission_program_offering_id: OFFERING_B,
        },
      ],
      admission_applicants: [
        { id: APPLICANT_A, institution_id: INST_A, first_name: "Asha", last_name: "Rao", mobile: "+919800000001", email: "asha@a.test" },
        { id: APPLICANT_B, institution_id: INST_B, first_name: "Bina", last_name: "Das", mobile: "+919800000002", email: "bina@b.test" },
      ],
      admission_program_offerings: [
        { id: OFFERING_B, institution_id: INST_B, programme_id: null, admission_intake_id: "intake-b" },
      ],
      admission_intakes: [{ id: "intake-b", institution_id: INST_B, name: "B Intake", admission_cycle_id: "cycle-b" }],
      admission_cycles: [{ id: "cycle-b", institution_id: INST_B, name: "B Cycle" }],
      admission_domain_events: [
        { id: EVENT_B, institution_id: INST_B, event_type: "OFFER_ISSUED", payload: { offer_number: "OFFER-B-SECRET" } },
      ],
      admission_offers: [],
      admission_confirmations: [],
      admission_interviews: [],
      admission_assessment_attempts: [],
      users: [
        { id: USER_A, institution_id: INST_A, email: "counsellor@a.test", full_name: "Counsellor A", data_class: "REAL" },
        { id: USER_B, institution_id: INST_B, email: "counsellor@b.test", full_name: "Counsellor B", data_class: "REAL" },
      ],
      admission_communication_templates: [
        {
          id: TPL_A,
          institution_id: INST_A,
          channel: "EMAIL",
          active: true,
          subject: "Hello",
          body_text: "Hello there",
          body_html: null,
          variable_map: {},
        },
      ],
      admission_communication_jobs: [],
      admission_communication_attempts: [],
      admission_automation_rules: [],
    },
    uniques: { admission_communication_jobs: [["institution_id", "idempotency_key"]] },
    rpc: {
      admissions_claim_communication_jobs: () => h.claimQueue.splice(0),
      admissions_complete_communication_job: (args) => {
        h.completed.push(args);
        return true;
      },
      admissions_fail_communication_job: (args) => {
        h.failed.push(args);
        return true;
      },
    },
  };
}

function job(overrides: Record<string, unknown>) {
  return {
    id: `job-${Math.random().toString(16).slice(2)}`,
    institution_id: INST_A,
    template_id: TPL_A,
    channel: "EMAIL",
    status: "PROCESSING",
    recipient_type: "LEAD",
    recipient_key: `lead:${LEAD_A}:email`,
    lead_id: LEAD_A,
    application_id: null,
    domain_event_id: null,
    created_by_user_id: USER_A,
    idempotency_key: "k",
    trigger_source: "AUTOMATION",
    attempt_count: 1,
    claim_token: "tok",
    ...overrides,
  };
}

beforeEach(() => {
  h.client = createMemorySupabase(seed());
  h.claimQueue = [];
  h.completed = [];
  h.failed = [];
  h.sendEmail.mockReset().mockResolvedValue({ ok: true, providerMessageId: "msg-1" });
  h.sendWhatsApp.mockReset().mockResolvedValue({ ok: true, providerMessageId: "wa-1" });
  h.audit.mockReset().mockResolvedValue(undefined);
});

async function runWorkerWith(jobRow: Record<string, unknown>) {
  const { processClaimedJobs } = await import("@/server/services/admissions/communications/worker");
  h.claimQueue = [jobRow];
  return processClaimedJobs();
}

describe("P0 — communication worker is bound to job.institution_id", () => {
  it("A job + A lead: PASS (delivers to the A lead only)", async () => {
    const summary = await runWorkerWith(job({}));
    expect(summary.sent).toBe(1);
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.sendEmail.mock.calls[0]![0].to).toBe("asha@a.test");
    expect(h.failed).toHaveLength(0);
  });

  const rejectCases: Array<[string, Record<string, unknown>]> = [
    ["A job + B lead", { lead_id: LEAD_B, recipient_key: `lead:${LEAD_B}:email` }],
    ["A job + A lead + B application", { application_id: APP_B }],
    ["A job + foreign applicant key", { recipient_type: "APPLICANT", application_id: APP_A, recipient_key: `applicant:${APPLICANT_B}:email` }],
    ["A job + foreign counsellor user", { recipient_type: "ASSIGNED_COUNSELLOR", recipient_key: `counsellor:${USER_B}` }],
    ["A job + guessed lead UUID", { lead_id: GUESSED, recipient_key: `lead:${GUESSED}:email` }],
    ["A job + lead key that differs from lead_id", { recipient_key: `lead:${LEAD_B}:email` }],
    ["A job + unknown recipient key scheme", { recipient_key: `student:${LEAD_A}` }],
  ];

  for (const trigger of ["AUTOMATION", "MANUAL", "REMINDER"]) {
    for (const [label, overrides] of rejectCases) {
      it(`${label} (${trigger}): REJECT without disclosure`, async () => {
        const summary = await runWorkerWith(job({ ...overrides, trigger_source: trigger }));
        expect(summary.sent).toBe(0);
        expect(summary.failed).toBe(1);
        expect(h.sendEmail).not.toHaveBeenCalled();
        expect(h.sendWhatsApp).not.toHaveBeenCalled();
        expect(h.failed).toHaveLength(1);
        expect(h.failed[0]).toMatchObject({
          p_retryable: false,
          p_error_category: "INVALID_DATA",
          p_error_message: "Job references data outside its institution",
        });
        const message = JSON.stringify(h.failed[0]);
        expect(message).not.toContain("bina@b.test");
        expect(message).not.toContain("counsellor@b.test");
      });
    }
  }

  it("retried job (attempt 4) with a foreign reference is still rejected", async () => {
    const summary = await runWorkerWith(job({ lead_id: LEAD_B, recipient_key: `lead:${LEAD_B}:email`, attempt_count: 4 }));
    expect(summary.failed).toBe(1);
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("template variables never read another institution's event payload or offering", async () => {
    const { buildTemplateVars } = await import("@/server/services/admissions/communications/worker");
    const vars = await buildTemplateVars(
      h.client as never,
      job({ application_id: APP_A, domain_event_id: EVENT_B }) as never,
    );
    expect(vars.institution_name).toBe("Institute A");
    expect(vars.lead_name).toBe("Asha Rao");
    expect(vars.application_number).toBe("APP-A-1");
    expect(vars.offer_number).toBeNull();
    expect(vars.intake_name ?? null).toBeNull();
    expect(vars.cycle_name ?? null).toBeNull();
    expect(JSON.stringify(vars)).not.toContain("OFFER-B-SECRET");
    expect(JSON.stringify(vars)).not.toContain("B Intake");
  });

  it("a template needing a variable that cannot be resolved fails clearly instead of sending blanks", async () => {
    h.client.db.tables.admission_communication_templates![0]!.subject = "Offer {{offer_number}}";
    const summary = await runWorkerWith(job({ application_id: APP_A }));
    expect(summary.failed).toBe(1);
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.failed[0]!.p_error_message).toContain("offer_number");
  });
});

function event(overrides: Record<string, unknown>) {
  return {
    id: "evt-a-1",
    institution_id: INST_A,
    event_type: "LEAD_QUALIFIED",
    aggregate_type: "ADMISSION_LEAD",
    aggregate_id: LEAD_A,
    payload: { lead_id: LEAD_A },
    ...overrides,
  } as never;
}

function rule(overrides: Record<string, unknown>) {
  return {
    id: `rule-${Math.random().toString(16).slice(2)}`,
    institution_id: INST_A,
    event_type: "LEAD_QUALIFIED",
    channel: "EMAIL",
    recipient_type: "LEAD",
    template_id: TPL_A,
    enabled: true,
    delay_seconds: 0,
    conditions: {},
    ...overrides,
  };
}

describe("P0 — automation engine resolves recipients only inside the event institution", () => {
  it("delivers one conversion acknowledgement with application data through the worker", async () => {
    const template = ADMISSION_DEFAULT_TEMPLATES.find((item) => item.code === "APPLICATION_RECEIVED")!;
    const tables = h.client.db.tables;
    Object.assign(tables.admission_communication_templates![0]!, {
      subject: template.subject,
      body_text: template.bodyText,
    });
    tables.admission_applications![0]!.admission_program_offering_id = "offering-a";
    tables.admission_program_offerings!.push({
      id: "offering-a", institution_id: INST_A, programme_id: "programme-a", admission_intake_id: "intake-a",
    });
    tables.admission_intakes!.push({
      id: "intake-a", institution_id: INST_A, name: "A Intake", admission_cycle_id: "cycle-a",
    });
    tables.admission_cycles!.push({ id: "cycle-a", institution_id: INST_A, name: "A Cycle" });
    tables.programmes = [{ id: "programme-a", institution_id: INST_A, name: "Management" }];
    tables.admission_automation_rules!.push(rule({
      event_type: "APPLICATION_CREATED",
      recipient_type: "APPLICANT",
      conditions: { default_rule_key: LEAD_CONVERSION_ACKNOWLEDGEMENT_RULE_KEY, converted_from_lead: true },
    }));
    const conversion = event({
      event_type: "APPLICATION_CREATED",
      aggregate_type: "ADMISSION_APPLICATION",
      aggregate_id: APP_A,
      payload: { lead_id: LEAD_A, application_id: APP_A, converted_from_lead: true },
    });
    const { processDomainEvent } = await import("@/server/services/admissions/communications/automation-engine");
    expect((await processDomainEvent(conversion)).jobsCreated).toBe(1);
    expect((await processDomainEvent(conversion)).jobsDuplicate).toBe(1);
    const summary = await runWorkerWith(job(tables.admission_communication_jobs![0]!));
    expect(summary.sent).toBe(1);
    expect(h.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      to: "asha@a.test",
      vars: expect.objectContaining({
        applicant_name: "Asha Rao",
        application_number: "APP-A-1",
        programme_name: "Management",
        cycle_name: "A Cycle",
      }),
    }));
  });

  it("A event + A lead: creates one job keyed to the A lead", async () => {
    h.client.db.tables.admission_automation_rules!.push(rule({}));
    const { processDomainEvent } = await import("@/server/services/admissions/communications/automation-engine");
    const result = await processDomainEvent(event({}));
    expect(result.jobsCreated).toBe(1);
    const jobs = h.client.db.tables.admission_communication_jobs!;
    expect(jobs[0]).toMatchObject({ institution_id: INST_A, lead_id: LEAD_A, recipient_key: `lead:${LEAD_A}:email` });
  });

  const skipCases: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
    ["payload lead from B", {}, { payload: { lead_id: LEAD_B }, aggregate_id: LEAD_B }],
    ["payload application from B", { recipient_type: "APPLICANT" }, { aggregate_type: "ADMISSION_APPLICATION", aggregate_id: APP_B, payload: { application_id: APP_B } }],
    ["payload applicant from B", { recipient_type: "APPLICANT" }, { aggregate_type: "ADMISSION_APPLICATION", aggregate_id: APP_A, payload: { application_id: APP_A, applicant_id: APPLICANT_B } }],
    ["payload owner user from B", { recipient_type: "ASSIGNED_COUNSELLOR" }, { payload: { lead_id: LEAD_A, new_owner_user_id: USER_B } }],
    ["guessed lead UUID", {}, { payload: { lead_id: GUESSED }, aggregate_id: GUESSED }],
  ];

  for (const [label, ruleOverrides, eventOverrides] of skipCases) {
    it(`${label}: no job is created`, async () => {
      h.client.db.tables.admission_automation_rules!.push(rule(ruleOverrides));
      const { processDomainEvent } = await import("@/server/services/admissions/communications/automation-engine");
      const result = await processDomainEvent(event(eventOverrides));
      expect(result.jobsCreated).toBe(0);
      expect(result.jobsSkipped).toBe(1);
      expect(h.client.db.tables.admission_communication_jobs).toHaveLength(0);
    });
  }

  it("CUSTOM_EMAIL rules create a job with a validated, lowercased custom key", async () => {
    h.client.db.tables.admission_automation_rules!.push(
      rule({ recipient_type: "CUSTOM_EMAIL", conditions: { custom_email: "Office@A.test" } }),
    );
    const { processDomainEvent } = await import("@/server/services/admissions/communications/automation-engine");
    const first = await processDomainEvent(event({}));
    const replay = await processDomainEvent(event({}));
    expect(first.jobsCreated).toBe(1);
    expect(replay.jobsCreated).toBe(0);
    expect(replay.jobsDuplicate).toBe(1);
    expect(h.client.db.tables.admission_communication_jobs![0]!.recipient_key).toBe("custom:office@a.test");
  });

  it("CUSTOM_EMAIL rules with an invalid address are skipped", async () => {
    h.client.db.tables.admission_automation_rules!.push(
      rule({ recipient_type: "CUSTOM_EMAIL", conditions: { custom_email: "not-an-email" } }),
    );
    const { processDomainEvent } = await import("@/server/services/admissions/communications/automation-engine");
    const result = await processDomainEvent(event({}));
    expect(result.jobsCreated).toBe(0);
  });
});

describe("P0 — manual jobs derive recipients from institution-verified records", () => {
  it("manual send to an A lead is queued with a server-derived key", async () => {
    const { createManualJob } = await import("@/server/services/admissions/communications/jobs");
    const created = await createManualJob({ templateId: TPL_A, channel: "EMAIL", recipientType: "LEAD", leadId: LEAD_A });
    expect(created).toMatchObject({ institution_id: INST_A, lead_id: LEAD_A, recipient_key: `lead:${LEAD_A}:email`, trigger_source: "MANUAL" });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "COMMUNICATION_JOB_QUEUED" }));
  });

  for (const [label, input] of [
    ["B lead", { recipientType: "LEAD", leadId: LEAD_B }],
    ["B application", { recipientType: "APPLICANT", applicationId: APP_B }],
    ["guessed UUID", { recipientType: "LEAD", leadId: GUESSED }],
  ] as const) {
    it(`manual send to ${label} is NOT_FOUND and queues nothing`, async () => {
      const { createManualJob } = await import("@/server/services/admissions/communications/jobs");
      await expect(
        createManualJob({ templateId: TPL_A, channel: "EMAIL", ...input }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(h.client.db.tables.admission_communication_jobs).toHaveLength(0);
    });
  }

  it("manual CUSTOM_EMAIL with an invalid address is rejected", async () => {
    const { createManualJob } = await import("@/server/services/admissions/communications/jobs");
    await expect(
      createManualJob({ templateId: TPL_A, channel: "EMAIL", recipientType: "CUSTOM_EMAIL", leadId: LEAD_A, customEmail: "bad@" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("manual MET invitation degrades cleanly when created_by_user_id/manual_stage columns lag in schema cache", async () => {
    const origFrom = h.client.from.bind(h.client);
    let firstInsert = true;
    const spy = vi.spyOn(h.client, "from").mockImplementation((table: string) => {
      const builder = origFrom(table);
      if (table !== "admission_communication_jobs") return builder;
      const origInsert = builder.insert.bind(builder);
      builder.insert = ((row: Record<string, unknown>) => {
        if (firstInsert && ("created_by_user_id" in row || "manual_stage" in row)) {
          firstInsert = false;
          return {
            select: () => ({
              single: async () => ({
                data: null,
                error: {
                  code: "PGRST204",
                  message: "Could not find the 'created_by_user_id' column of 'admission_communication_jobs' in the schema cache",
                },
              }),
            }),
          } as never;
        }
        return origInsert(row);
      }) as typeof builder.insert;
      return builder;
    });

    try {
      const { createManualJob } = await import("@/server/services/admissions/communications/jobs");
      const created = await createManualJob({
        templateId: TPL_A,
        channel: "EMAIL",
        recipientType: "APPLICANT",
        applicationId: APP_A,
        idempotencyKey: "met-invitation:attempt-1",
        variableOverrides: { assessment_url: "https://issm.example/met/secret-token" },
      });
      expect(created).toMatchObject({
        institution_id: INST_A,
        application_id: APP_A,
        idempotency_key: "met-invitation:attempt-1",
        trigger_source: "MANUAL",
      });
    } finally {
      spy.mockRestore();
    }
  });
});

describe("P1 — manual retry re-queues the same job without erasing history", () => {
  function seedJob(overrides: Record<string, unknown>) {
    const row = {
      id: "job-retry",
      institution_id: INST_A,
      status: "FAILED",
      attempt_count: 5,
      retry_attempt_base: 0,
      last_error_category: "PROVIDER_ERROR",
      last_error_message: "boom",
      claim_token: "old",
      ...overrides,
    };
    h.client.db.tables.admission_communication_jobs!.push(row);
    h.client.db.tables.admission_communication_attempts!.push({ id: "att-1", job_id: "job-retry", attempt_number: 5, result: "FAILED" });
    return row;
  }

  it("resets to PENDING with a fresh retry budget and keeps attempt rows", async () => {
    seedJob({});
    const { retryCommunicationJob } = await import("@/server/services/admissions/communications/jobs");
    const updated = await retryCommunicationJob("job-retry");
    expect(updated).toMatchObject({ status: "PENDING", attempt_count: 5, retry_attempt_base: 5, claim_token: null, last_error_message: null });
    expect(h.client.db.tables.admission_communication_jobs).toHaveLength(1);
    expect(h.client.db.tables.admission_communication_attempts).toHaveLength(1);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "COMMUNICATION_JOB_RETRIED" }));
  });

  it("refuses to retry a job that is not FAILED/CANCELLED", async () => {
    seedJob({ status: "SENT" });
    const { retryCommunicationJob } = await import("@/server/services/admissions/communications/jobs");
    await expect(retryCommunicationJob("job-retry")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("cannot retry another institution's job", async () => {
    seedJob({ institution_id: INST_B });
    const { retryCommunicationJob } = await import("@/server/services/admissions/communications/jobs");
    await expect(retryCommunicationJob("job-retry")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(h.client.db.tables.admission_communication_jobs![0]!.status).toBe("FAILED");
  });
});

describe("P0 — automated delivery REAL/TEST scope verification", () => {
  const REAL_SCOPE_A = "aaaaaaaa-9999-4000-8000-000000000001";
  const TEST_SCOPE_A = "aaaaaaaa-9999-4000-8000-000000000002";

  beforeEach(() => {
    h.client.db.tables.data_scopes = [
      { id: REAL_SCOPE_A, institution_id: INST_A, kind: "REAL" },
      { id: TEST_SCOPE_A, institution_id: INST_A, kind: "TEST" },
    ];
    h.client.db.tables.admission_integration_intake_events = [];
  });

  it("delivers automated email for a website application even when scope_id is null", async () => {
    h.client.db.tables.admission_applications![0]!.scope_id = null;
    h.client.db.tables.admission_applications![0]!.created_by = null;
    h.client.db.tables.admission_applications![0]!.application_channel = "WEBSITE";

    const summary = await runWorkerWith(
      job({
        created_by_user_id: null,
        lead_id: null,
        application_id: APP_A,
        recipient_type: "APPLICANT",
        recipient_key: `applicant:${APPLICANT_A}:email`,
        trigger_source: "AUTOMATION",
      }),
    );
    expect(summary.sent).toBe(1);
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("delivers automated email for a converted application when lead.scope_id is null and application is REAL", async () => {
    h.client.db.tables.admission_leads![0]!.scope_id = null;
    h.client.db.tables.admission_applications![0]!.scope_id = REAL_SCOPE_A;

    const summary = await runWorkerWith(
      job({
        created_by_user_id: null,
        lead_id: LEAD_A,
        application_id: APP_A,
        recipient_type: "APPLICANT",
        recipient_key: `applicant:${APPLICANT_A}:email`,
        trigger_source: "AUTOMATION",
      }),
    );
    expect(summary.sent).toBe(1);
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("fails closed for TEST-scoped applications or TEST-scoped leads", async () => {
    h.client.db.tables.admission_applications![0]!.scope_id = TEST_SCOPE_A;
    const appSummary = await runWorkerWith(
      job({
        created_by_user_id: null,
        lead_id: null,
        application_id: APP_A,
        recipient_type: "APPLICANT",
        recipient_key: `applicant:${APPLICANT_A}:email`,
        trigger_source: "AUTOMATION",
      }),
    );
    expect(appSummary.sent).toBe(0);
    expect(appSummary.failed).toBe(1);
    expect(h.failed[0]!.p_error_message).toBe("TEST scope cannot send live messages.");

    h.failed = [];
    h.client.db.tables.admission_leads![0]!.scope_id = TEST_SCOPE_A;
    h.client.db.tables.admission_applications![0]!.scope_id = REAL_SCOPE_A;
    const leadTestSummary = await runWorkerWith(
      job({
        created_by_user_id: null,
        lead_id: LEAD_A,
        application_id: APP_A,
        recipient_type: "APPLICANT",
        recipient_key: `applicant:${APPLICANT_A}:email`,
        trigger_source: "AUTOMATION",
      }),
    );
    expect(leadTestSummary.sent).toBe(0);
    expect(leadTestSummary.failed).toBe(1);
    expect(h.failed[0]!.p_error_message).toBe("TEST scope cannot send live messages.");
  });

  it("fails closed when neither scope nor trusted provenance can verify REAL", async () => {
    h.client.db.tables.admission_applications![0]!.scope_id = null;
    h.client.db.tables.admission_applications![0]!.created_by = null;
    h.client.db.tables.admission_applications![0]!.application_channel = null;

    const summary = await runWorkerWith(
      job({
        created_by_user_id: null,
        lead_id: null,
        application_id: APP_A,
        recipient_type: "APPLICANT",
        recipient_key: `applicant:${APPLICANT_A}:email`,
        trigger_source: "AUTOMATION",
      }),
    );
    expect(summary.sent).toBe(0);
    expect(summary.failed).toBe(1);
    expect(h.failed[0]!.p_error_message).toBe("Message scope is not verified.");
  });
});
