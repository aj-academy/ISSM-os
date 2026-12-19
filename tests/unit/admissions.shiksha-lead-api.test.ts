/**
 * Shiksha partner API — route + processor against the in-memory intake harness.
 * No Production/QA credentials; no live posts; no communication workers.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdmissionLeadIntakePayload } from "@/types/admissions";
import {
  INST,
  OTHER_INST,
  createIntakeHarness,
  type IntakeHarness,
} from "../helpers/intake-harness";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  h: null as unknown as IntakeHarness,
  secretsByInstitution: {} as Record<string, Record<string, string>>,
  integrationEnabled: true,
  payloads: [] as AdmissionLeadIntakePayload[],
  rateAllowed: true,
  programmeMaps: [] as Array<{
    external_value: string;
    programme_code: string | null;
    programme_id: string | null;
    admission_program_offering_id: string | null;
  }>,
  communicationImports: [] as string[],
}));

vi.mock("@/server/services/admissions/integrations", () => ({
  loadIntegrationForWebhook: async (input: {
    institutionId: string;
    provider: string;
  }) => {
    if (input.provider !== "SHIKSHA") return null;
    if (!state.secretsByInstitution[input.institutionId]) return null;
    if (!state.integrationEnabled) return null;
    return {
      id: `integration-${input.institutionId.slice(0, 4)}`,
      institution_id: input.institutionId,
      provider: "SHIKSHA",
      enabled: true,
      config: {},
    };
  },
  loadIntegrationSecrets: async (institutionId: string) =>
    state.secretsByInstitution[institutionId] ?? {},
  loadFieldMappingsForIntake: async () => [],
  loadProgrammeMappingsForIntake: async () => state.programmeMaps,
  safeTimingEqual: (a: string, b: string) => a.length > 0 && a === b,
}));

vi.mock("@/server/services/admissions/lead-intake", () => ({
  processAdmissionLeadIntake: (payload: AdmissionLeadIntakePayload) => {
    state.payloads.push(payload);
    return state.h.engine.process(payload);
  },
}));

vi.mock("@/server/services/admissions/rate-limit", () => ({
  consumeAdmissionApiRateLimit: async () => state.rateAllowed,
  shikshaLeadRateBucketKey: (institutionId: string, ip: string | null) =>
    `sk:${institutionId}:${ip ?? "none"}`,
  collegeduniaLeadRateBucketKey: (institutionId: string, ip: string | null) =>
    `cd:${institutionId}:${ip ?? "none"}`,
  websiteLeadRateBucketKey: (institutionId: string, ip: string | null) =>
    `web:${institutionId}:${ip ?? "none"}`,
}));

vi.mock("@/server/services/admissions/vendor-operational-alerts", () => ({
  notifyVendorAuthFailureThreshold: async () => undefined,
}));

vi.mock("@/server/services/admissions/communications/jobs", () => ({
  enqueueCommunicationJob: async () => {
    state.communicationImports.push("jobs");
    throw new Error("communications must not run during Shiksha unit tests");
  },
}));

const SK_KEY = "shiksha-api-key-inst-a-0001";
const OTHER_KEY = "shiksha-api-key-inst-b-0002";

beforeEach(() => {
  state.h = createIntakeHarness({ now: () => new Date("2026-11-30T10:00:00.000Z") });
  state.payloads = [];
  state.rateAllowed = true;
  state.integrationEnabled = true;
  state.programmeMaps = [];
  state.communicationImports = [];
  state.secretsByInstitution = {
    [INST]: { api_key: SK_KEY },
    [OTHER_INST]: { api_key: OTHER_KEY },
  };
});

async function post(
  body: unknown,
  headers: Record<string, string> = { "x-issm-lead-key": SK_KEY },
  institutionId = INST,
) {
  const { POST } = await import(
    "@/app/api/public/admissions/partners/shiksha/[institutionId]/route"
  );
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const res = await POST(
    new Request(
      `http://localhost/api/public/admissions/partners/shiksha/${institutionId}`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.50",
          ...headers,
        },
        body: text,
      },
    ),
    { params: Promise.resolve({ institutionId }) },
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const lead = {
  external_lead_id: "sk-1",
  name: "Kabir Rao",
  mobile: "9812345678",
  email: "kabir@example.com",
  course: "Unknown Partner Course",
  City: "Chennai",
  State: "Tamil Nadu",
  Faculty: "Management",
  Specialisation: "Marketing",
  utm_medium: "affiliate",
  utm_campaign: "sk-spring",
  consent_given: true,
};

describe("Shiksha lead API", () => {
  it("creates a SHIKSHA lead with dynamic campaign/medium and programme-neutral unknown course", async () => {
    const res = await post(lead);
    expect(res).toMatchObject({ status: 201, body: { ok: true, result: "CREATED" } });
    expect(state.h.leads[0]).toMatchObject({ source: "SHIKSHA", programme_id: null });
    expect(state.payloads[0]).toMatchObject({
      provider: "SHIKSHA",
      source: "SHIKSHA",
      formOrCampaign: "sk-spring",
      programmeCode: null,
      idempotencyKey: "shiksha:sk-1",
    });
    expect(state.payloads[0]!.enquirySummary).toContain("Course interest: Unknown Partner Course");
    expect(state.payloads[0]!.enquirySummary).toContain("Faculty: Management");
    expect(state.payloads[0]!.receiptRef).toMatchObject({
      utm_medium: "affiliate",
      utm_campaign: "sk-spring",
    });
    expect(state.communicationImports).toHaveLength(0);
  });

  it("maps a recognised course via programme mappings", async () => {
    state.programmeMaps = [
      {
        external_value: "MBA",
        programme_code: "MBA",
        programme_id: "prog-1",
        admission_program_offering_id: null,
      },
    ];
    state.h.faults.programme = { ok: true, programmeId: "prog-1", offeringId: null };
    const res = await post({ ...lead, external_lead_id: "sk-mapped", course: "MBA" });
    expect(res.status).toBe(201);
    expect(state.payloads[0]!.programmeCode).toBe("MBA");
    expect(state.h.leads[0]!.programme_id).toBe("prog-1");
  });

  it("accepts partner lead_id as external id without CRM override", async () => {
    const res = await post({
      ...lead,
      external_lead_id: undefined,
      lead_id: "partner-native-77",
    });
    expect(res.status).toBe(201);
    expect(state.payloads[0]!.externalLeadId).toBe("partner-native-77");
    expect(state.payloads[0]!.idempotencyKey).toBe("shiksha:partner-native-77");
  });

  it("rejects invalid authentication and cross-institution keys", async () => {
    expect((await post(lead, { "x-issm-lead-key": "nope" })).status).toBe(401);
    expect((await post(lead, {})).status).toBe(401);
    expect(
      (await post(lead, { "x-issm-lead-key": SK_KEY }, OTHER_INST)).status,
    ).toBe(401);
    expect(state.h.leads).toHaveLength(0);
  });

  it("rejects submissions when the Shiksha integration is disabled", async () => {
    state.integrationEnabled = false;
    const res = await post(lead);
    expect(res).toMatchObject({ status: 404, body: { reason: "NOT_FOUND" } });
    expect(state.h.leads).toHaveLength(0);
  });

  it("dedupes by mobile without disclosing existing lead id", async () => {
    await post(lead);
    const res = await post({ ...lead, external_lead_id: "sk-2" });
    expect(res).toMatchObject({ status: 200, body: { ok: true, result: "DUPLICATE" } });
    expect(res.body.leadId).toBeUndefined();
    expect(state.h.leads).toHaveLength(1);
  });

  it("replays repeated external lead id", async () => {
    await post(lead);
    const replay = await post(lead);
    expect(replay.status).toBe(201);
    expect(replay.body.result).toBe("CREATED");
    expect(state.h.leads).toHaveLength(1);
  });

  it("forces SHIKSHA source and ignores privileged body overrides", async () => {
    const res = await post({
      ...lead,
      external_lead_id: "sk-spoof",
      source: "WEBSITE",
      institution_id: OTHER_INST,
      assigned_to_user_id: "hacker",
      service_role_key: "leak",
    });
    expect(res.status).toBe(201);
    expect(state.payloads[0]!.source).toBe("SHIKSHA");
    expect(JSON.stringify(state.payloads[0])).not.toContain("service_role");
  });

  it("rate limits before intake work", async () => {
    state.rateAllowed = false;
    expect((await post(lead)).status).toBe(429);
    expect(state.h.receipts.size).toBe(0);
  });

  it("rejects consent denial", async () => {
    const res = await post({ ...lead, external_lead_id: "sk-consent", consent_given: false });
    expect(res).toMatchObject({ status: 400, body: { reason: "CONSENT_REQUIRED" } });
    expect(state.h.leads).toHaveLength(0);
  });

  it("does not invoke WhatsApp/email job modules on create", async () => {
    await post({ ...lead, external_lead_id: "sk-no-comm" });
    expect(state.communicationImports).toHaveLength(0);
  });
});
