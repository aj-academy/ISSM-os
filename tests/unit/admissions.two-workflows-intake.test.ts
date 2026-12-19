import { beforeEach, describe, expect, it, vi } from "vitest";
import { isDuplicateIdentityMismatch } from "@/server/services/admissions/lead-duplicate-inbox";

vi.mock("server-only", () => ({}));

type Row = Record<string, unknown>;

const mockDb = {
  applicants: [] as Row[],
  applications: [] as Row[],
  receipts: [] as Row[],
  leads: [] as Row[],
  crmEvents: [] as Row[],
  domainEvents: [] as Row[],
  offerings: [
    {
      id: "11111111-2222-4333-8444-555555555555",
      institution_id: "fc4973e1-e90b-4fb4-87f0-790646b0f7e0",
      code: "MBA-2026",
      status: "OPEN",
    },
  ] as Row[],
};

let idCounter = 1;
function nextUuid(prefix = "00000000-0000-4000-8000-") {
  const suffix = String(idCounter++).padStart(12, "0");
  return `${prefix}${suffix}`;
}

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/services/admissions/rate-limit", () => ({
  consumeAdmissionApiRateLimit: async () => true,
  websiteLeadRateBucketKey: (inst: string, ip: string | null) => `${inst}:${ip ?? "none"}`,
}));

vi.mock("@/server/services/admissions/integrations", () => ({
  loadIntegrationForWebhook: async ({ institutionId }: { institutionId: string }) => ({
    id: "75f5caf9-c391-464a-9f65-c591d28aa41c",
    institution_id: institutionId,
    provider: "WEBSITE_API",
  }),
  loadIntegrationSecrets: async () => ({
    api_key: "qa_secret_key_123",
  }),
  loadFieldMappingsForIntake: async () => [],
  safeTimingEqual: (a: string, b: string) => a === b,
}));

vi.mock("@/server/services/admissions/application-offering-resolver", () => ({
  resolveOfferingForInstitution: async ({
    reference,
  }: {
    reference: { offeringId?: string; offeringCode?: string; programmeCode?: string };
  }) => {
    if (
      reference.offeringId === "11111111-2222-4333-8444-555555555555" ||
      reference.offeringCode === "MBA-2026" ||
      reference.programmeCode === "MBA"
    ) {
      return {
        ok: true,
        offeringId: "11111111-2222-4333-8444-555555555555",
      };
    }
    return {
      ok: false,
      result: "FAILED_MAPPING",
      reason: "UNKNOWN_PROGRAMME",
    };
  },
}));

vi.mock("@/server/services/admissions/document-requests", () => ({
  maybeEmitDocumentsRequiredAfterSubmission: async () => undefined,
}));

function getTableArray(table: string): Row[] {
  switch (table) {
    case "admission_applicants":
      return mockDb.applicants;
    case "admission_applications":
      return mockDb.applications;
    case "admission_application_intake_receipts":
      return mockDb.receipts;
    case "admission_leads":
      return mockDb.leads;
    case "admission_lead_crm_events":
      return mockDb.crmEvents;
    case "admission_program_offerings":
      return mockDb.offerings;
    default:
      return [];
  }
}

function createQueryBuilder(table: string) {
  const rows = getTableArray(table);
  const predicates: Array<(row: Row) => boolean> = [];
  let pendingUpdate: Row | null = null;
  let pendingInsert: Row | Row[] | null = null;
  let limitCount: number | null = null;

  const applyPredicates = () => rows.filter((row) => predicates.every((fn) => fn(row)));

  const execute = () => {
    if (pendingInsert !== null) {
      const toInsert = Array.isArray(pendingInsert) ? pendingInsert : [pendingInsert];
      const inserted = toInsert.map((item) => {
        const record: Row = {
          id: (item.id as string | undefined) ?? nextUuid(),
          created_at: new Date().toISOString(),
          ...item,
        };
        rows.push(record);
        return record;
      });
      return { data: Array.isArray(pendingInsert) ? inserted : inserted[0], error: null };
    }
    if (pendingUpdate !== null) {
      const matched = applyPredicates();
      for (const row of matched) {
        Object.assign(row, pendingUpdate);
      }
      return { data: matched, error: null };
    }
    let matched = applyPredicates();
    if (limitCount !== null) matched = matched.slice(0, limitCount);
    return { data: matched, error: null };
  };

  const builder = {
    select() {
      return builder;
    },
    insert(payload: Row | Row[]) {
      pendingInsert = payload;
      return builder;
    },
    update(patch: Row) {
      pendingUpdate = patch;
      return builder;
    },
    eq(col: string, val: unknown) {
      predicates.push((r) => r[col] === val);
      return builder;
    },
    ilike(col: string, val: string) {
      const needle = String(val).toLowerCase();
      predicates.push((r) => String(r[col] ?? "").toLowerCase() === needle);
      return builder;
    },
    is(col: string, val: unknown) {
      predicates.push((r) => (r[col] ?? null) === val);
      return builder;
    },
    in(col: string, vals: unknown[]) {
      predicates.push((r) => vals.includes(r[col]));
      return builder;
    },
    or(expr: string) {
      const parts = expr.split(",");
      predicates.push((r) =>
        parts.some((p) => {
          const [col, op, val] = p.split(".");
          if (op === "eq") return String(r[col!] ?? "") === val;
          return false;
        }),
      );
      return builder;
    },
    limit(n: number) {
      limitCount = n;
      return builder;
    },
    async maybeSingle() {
      const res = execute();
      const first = Array.isArray(res.data) ? (res.data[0] ?? null) : (res.data ?? null);
      return { data: first, error: null };
    },
    async single() {
      const res = execute();
      const first = Array.isArray(res.data) ? (res.data[0] ?? null) : (res.data ?? null);
      return {
        data: first,
        error: first ? null : { code: "PGRST116", message: "Not found" },
      };
    },
    // Allow awaiting builder directly
    then(
      onFulfilled?: (value: { data: unknown; error: null }) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) {
      return Promise.resolve(execute()).then(onFulfilled, onRejected);
    },
  };

  return builder;
}

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => createQueryBuilder(table),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "admissions_next_application_number") {
        const nextNum = `ISSM-ADM-2026-${String(mockDb.applications.length + 1).padStart(6, "0")}`;
        return { data: nextNum, error: null };
      }
      if (fn === "admissions_emit_domain_event") {
        mockDb.domainEvents.push(args);
        return { data: null, error: null };
      }
      return { data: null, error: null };
    },
  }),
}));

import { processWebsiteApplicationApi } from "@/server/services/admissions/providers/website-application-api";

const INST_ID = "fc4973e1-e90b-4fb4-87f0-790646b0f7e0";
const API_KEY = "qa_secret_key_123";

describe("QA Verification — Paid Admission Form -> Applications Directly", () => {
  beforeEach(() => {
    mockDb.applicants.length = 0;
    mockDb.applications.length = 0;
    mockDb.receipts.length = 0;
    mockDb.leads.length = 0;
    mockDb.crmEvents.length = 0;
    mockDb.domainEvents.length = 0;
  });

  it("1. rejects failed or unverified payment callbacks without creating Applicant, Application, or Lead", async () => {
    const failedRes = await processWebsiteApplicationApi({
      institutionId: INST_ID,
      apiKey: API_KEY,
      clientIp: "127.0.0.1",
      contentLength: 250,
      idempotencyKey: "ISSMAPPREG-QA-FAIL-001",
      payload: {
        external_submission_id: "ISSMAPPREG-QA-FAIL-001",
        firstname: "Kiran",
        admlstname: "Patel",
        Admemail: "kiran.patel@example.com",
        admMblNumber: "9876500001",
        programme_code: "MBA",
        camspay_status_code: "FAILURE",
        payment_status: "failed",
        amount_paid: "999.00",
      },
    });

    expect(failedRes.ok).toBe(false);
    expect(failedRes.status).toBe(400);
    expect(failedRes.result).toBe("INVALID");
    expect(failedRes.reason).toBe("PAYMENT_NOT_VERIFIED");
    expect(failedRes.paymentVerified).toBe(false);
    expect(failedRes.paymentStatus).toBe("FAILED");

    expect(mockDb.applicants).toHaveLength(0);
    expect(mockDb.applications).toHaveLength(0);
    expect(mockDb.leads).toHaveLength(0);
    expect(mockDb.receipts).toHaveLength(1);
    expect(mockDb.receipts[0]?.result).toBe("INVALID");
    expect(mockDb.receipts[0]?.reason).toBe("PAYMENT_NOT_VERIFIED");
  });

  it("2. creates Applicant and SUBMITTED Application directly with verified payment reference and DOES NOT create an artificial Lead when no lead exists", async () => {
    const res = await processWebsiteApplicationApi({
      institutionId: INST_ID,
      apiKey: API_KEY,
      clientIp: "127.0.0.1",
      contentLength: 300,
      idempotencyKey: "ISSMAPPREG-QA-NOLEAD-001",
      payload: {
        external_submission_id: "ISSMAPPREG-QA-NOLEAD-001",
        application_ref: "ISSMAPPREG-QA-NOLEAD-001",
        firstname: "Aarav",
        admlstname: "Mehta",
        Admemail: "aarav.mehta@example.com",
        admMblNumber: "+91 98765 00002",
        programme_code: "MBA",
        payment_status: "captured",
        camspay_status_code: "RC111",
        amount_paid: "999.00",
        camspay_ref: "CAMS-TXN-2026-0002",
        bank_ref_no: "HDFC-BNK-8899",
      },
    });

    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    expect(res.result).toBe("SUBMITTED");
    expect(res.applicationId).toBeTruthy();
    expect(res.applicationNumber).toBe("ISSM-ADM-2026-000001");
    expect(res.applicantId).toBeTruthy();
    expect(res.linkedLeadId).toBeNull();
    expect(res.linkedLeadNumber).toBeNull();
    expect(res.paymentVerified).toBe(true);
    expect(res.paymentStatus).toBe("PAID");
    expect(res.paymentReference).toBe("CAMS-TXN-2026-0002");

    // Verify no artificial lead was created
    expect(mockDb.leads).toHaveLength(0);
    expect(mockDb.applicants).toHaveLength(1);
    expect(mockDb.applications).toHaveLength(1);
    // Payment submits the application; it does NOT automatically confirm admission
    expect(mockDb.applications[0]?.status).toBe("SUBMITTED");
    expect(mockDb.applications[0]?.application_channel).toBe("WEBSITE");

    // Verify APPLICATION_FEE_PAID event was emitted
    const feeEvent = mockDb.domainEvents.find((e) => e.p_event_type === "APPLICATION_FEE_PAID");
    expect(feeEvent).toBeDefined();
  });

  it("3. prevents duplicate Applications on repeated gateway callbacks (idempotency)", async () => {
    const payload = {
      external_submission_id: "ISSMAPPREG-QA-REPEAT-001",
      application_ref: "ISSMAPPREG-QA-REPEAT-001",
      firstname: "Divya",
      admlstname: "Nair",
      Admemail: "divya.nair@example.com",
      admMblNumber: "9876500003",
      programme_code: "MBA",
      payment_status: "captured",
      camspay_status_code: "RC111",
      amount_paid: "999.00",
      camspay_ref: "CAMS-TXN-2026-0003",
    };

    const first = await processWebsiteApplicationApi({
      institutionId: INST_ID,
      apiKey: API_KEY,
      clientIp: "127.0.0.1",
      contentLength: 300,
      idempotencyKey: "ISSMAPPREG-QA-REPEAT-001",
      payload,
    });
    expect(first.ok).toBe(true);
    expect(first.result).toBe("SUBMITTED");

    const second = await processWebsiteApplicationApi({
      institutionId: INST_ID,
      apiKey: API_KEY,
      clientIp: "127.0.0.1",
      contentLength: 300,
      idempotencyKey: "ISSMAPPREG-QA-REPEAT-001",
      payload,
    });
    expect(second.ok).toBe(true);
    expect(second.result).toBe("DUPLICATE");
    expect(second.reason).toBe("IDEMPOTENT_REPLAY");
    expect(second.applicationId).toBe(first.applicationId);
    expect(second.applicationNumber).toBe(first.applicationNumber);
    expect(second.applicantId).toBe(first.applicantId);
    expect(second.paymentVerified).toBe(true);
    expect(second.paymentStatus).toBe("PAID");
    expect(second.paymentReference).toBe("CAMS-TXN-2026-0003");

    expect(mockDb.applicants).toHaveLength(1);
    expect(mockDb.applications).toHaveLength(1);
    expect(mockDb.leads).toHaveLength(0);
  });

  it("4. safely links an existing open Lead when mobile and identity match", async () => {
    const existingLeadId = "lead-uuid-0000-4000-8000-000000000101";
    mockDb.leads.push({
      id: existingLeadId,
      institution_id: INST_ID,
      lead_number: "ISSM-LEAD-2026-000101",
      first_name: "Priya",
      middle_name: null,
      last_name: "Sharma",
      email: "priya.sharma@example.com",
      mobile: "9876500004",
      mobile_canonical: "9876500004",
      status: "QUALIFIED",
      source: "WEBSITE",
      converted_applicant_id: null,
      converted_application_id: null,
      converted_at: null,
      deleted_at: null,
    });

    const res = await processWebsiteApplicationApi({
      institutionId: INST_ID,
      apiKey: API_KEY,
      clientIp: "127.0.0.1",
      contentLength: 300,
      idempotencyKey: "ISSMAPPREG-QA-LINKLEAD-001",
      payload: {
        external_submission_id: "ISSMAPPREG-QA-LINKLEAD-001",
        firstname: "Priya",
        admlstname: "Sharma",
        Admemail: "priya.sharma@example.com",
        admMblNumber: "9876500004",
        programme_code: "MBA",
        payment_status: "captured",
        camspay_status_code: "RC111",
        amount_paid: "999.00",
        camspay_ref: "CAMS-TXN-2026-0004",
      },
    });

    expect(res.ok).toBe(true);
    expect(res.result).toBe("SUBMITTED");
    expect(res.linkedLeadId).toBe(existingLeadId);
    expect(res.linkedLeadNumber).toBe("ISSM-LEAD-2026-000101");

    // Existing lead is converted & linked to the new application; no extra lead created
    expect(mockDb.leads).toHaveLength(1);
    expect(mockDb.leads[0]?.status).toBe("CONVERTED");
    expect(mockDb.leads[0]?.converted_application_id).toBe(res.applicationId);
    expect(mockDb.leads[0]?.converted_applicant_id).toBe(res.applicantId);
    expect(mockDb.leads[0]?.source).toBe("WEBSITE");

    // CRM timeline event recorded on lead
    expect(mockDb.crmEvents).toHaveLength(1);
    expect(mockDb.crmEvents[0]?.lead_id).toBe(existingLeadId);
    expect(mockDb.crmEvents[0]?.event_type).toBe("STATUS_CHANGED");
    expect(mockDb.crmEvents[0]?.from_value).toBe("QUALIFIED");
    expect(mockDb.crmEvents[0]?.to_value).toBe("CONVERTED");
  });

  it("5. does NOT auto-link or overwrite an existing Lead if the name conflicts on the same mobile", async () => {
    const existingLeadId = "lead-uuid-0000-4000-8000-000000000102";
    mockDb.leads.push({
      id: existingLeadId,
      institution_id: INST_ID,
      lead_number: "ISSM-LEAD-2026-000102",
      first_name: "Ramesh",
      middle_name: null,
      last_name: "Kumar",
      email: "ramesh.kumar@example.com",
      mobile: "9876500005",
      mobile_canonical: "9876500005",
      status: "CONTACTED",
      source: "CAMPAIGN",
      converted_applicant_id: null,
      converted_application_id: null,
      converted_at: null,
      deleted_at: null,
    });

    const res = await processWebsiteApplicationApi({
      institutionId: INST_ID,
      apiKey: API_KEY,
      clientIp: "127.0.0.1",
      contentLength: 300,
      idempotencyKey: "ISSMAPPREG-QA-CONFLICT-001",
      payload: {
        external_submission_id: "ISSMAPPREG-QA-CONFLICT-001",
        firstname: "Suresh",
        admlstname: "Verma",
        Admemail: "suresh.verma@example.com",
        admMblNumber: "9876500005",
        programme_code: "MBA",
        payment_status: "captured",
        camspay_status_code: "RC111",
        amount_paid: "999.00",
        camspay_ref: "CAMS-TXN-2026-0005",
      },
    });

    expect(res.ok).toBe(true);
    expect(res.result).toBe("SUBMITTED");
    expect(res.applicationId).toBeTruthy();
    expect(res.linkedLeadId).toBeNull();

    // Existing lead remains untouched; no second lead created
    expect(mockDb.leads).toHaveLength(1);
    expect(mockDb.leads[0]?.first_name).toBe("Ramesh");
    expect(mockDb.leads[0]?.status).toBe("CONTACTED");
    expect(mockDb.leads[0]?.converted_application_id).toBeNull();
  });

  it("6. Enquiry 661: email match with different mobile/name flags identity review and leaves existing lead untouched", () => {
    const mismatch = isDuplicateIdentityMismatch({
      incomingFirstName: "Kavitha",
      incomingLastName: "S",
      incomingEmail: "student@example.com",
      incomingMobile: "9876599999",
      existingFirstName: "Arun",
      existingLastName: "Kumar",
      existingDisplayName: "Arun Kumar",
      existingEmail: "student@example.com",
      existingMobile: "9876500001",
      matchReason: "AMBIGUOUS_MOBILE_EMAIL_CONFLICT",
    });
    expect(mismatch).toBe(true);
  });
});
