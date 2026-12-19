/**
 * Provider-level closure checks: the real Meta / Google Ads / Website
 * processors and the Sheets row loop run against the in-memory intake
 * harness. Only DB-bound modules (integration config, intake service,
 * rate limiter) are replaced.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdmissionLeadIntakePayload, AdmissionLeadIntakeResult } from "@/types/admissions";
import {
  INST,
  INTEGRATION,
  OTHER_INST,
  createIntakeHarness,
  type IntakeHarness,
} from "../helpers/intake-harness";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  h: null as unknown as IntakeHarness,
  secretsByInstitution: {} as Record<string, Record<string, string>>,
  payloads: [] as AdmissionLeadIntakePayload[],
  rateAllowed: true,
}));

vi.mock("@/server/services/admissions/integrations", () => ({
  loadIntegrationForWebhook: async (input: { institutionId: string; provider: string }) =>
    state.secretsByInstitution[input.institutionId]
      ? {
          id: `integration-${input.institutionId.slice(0, 4)}`,
          institution_id: input.institutionId,
          provider: input.provider,
          enabled: true,
          config: {},
        }
      : null,
  loadIntegrationSecrets: async (institutionId: string) => state.secretsByInstitution[institutionId] ?? {},
  loadFieldMappingsForIntake: async () => [],
  defaultSourceForProvider: (provider: string) =>
    (
      {
        META_LEAD_ADS: "META_LEAD_ADS",
        GOOGLE_ADS_LEAD_FORMS: "GOOGLE_ADS",
        GOOGLE_SHEETS: "GOOGLE_SHEETS",
        WEBSITE_API: "WEBSITE",
      } as Record<string, string>
    )[provider],
  safeTimingEqual: (a: string, b: string) =>
    a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b)),
}));

vi.mock("@/server/services/admissions/lead-intake", () => ({
  getAdmissionIntakeEngine: () => state.h.engine,
  getAdmissionIntakeReceipt: (institutionId: string, eventId: string) =>
    state.h.store.getReceipt(institutionId, eventId),
  processAdmissionLeadIntake: (payload: AdmissionLeadIntakePayload) => {
    state.payloads.push(payload);
    return state.h.engine.process(payload);
  },
}));

vi.mock("@/server/services/admissions/rate-limit", () => ({
  consumeAdmissionApiRateLimit: async () => state.rateAllowed,
  websiteLeadRateBucketKey: (institutionId: string, ip: string | null) => `${institutionId}:${ip ?? "none"}`,
}));

vi.mock("@/server/services/admissions/lead-sources", () => ({
  resolveSourceByCodeOrId: async (opts: { institutionId: string; sourceCode?: string | null; sourceId?: string | null }) => ({
    id: opts.sourceId ?? `src-${opts.sourceCode ?? "test"}`,
    institution_id: opts.institutionId,
    code: opts.sourceCode ?? "WEBSITE",
    name: opts.sourceCode ?? "Website",
    category: "ORGANIC",
    is_active: true,
  }),
  recordLeadSourceAttribution: async () => ({ attributionId: "attr-closure-test-1" }),
}));

vi.mock("@/server/services/admissions/lead-duplicate-inbox", () => ({
  recordDuplicateSubmission: async () => ({ id: "dup-closure-test-1" }),
}));

const APP_SECRET = "meta-app-secret-for-unit-tests";
const PAGE_TOKEN = "EAAunit-test-page-token";
const GOOGLE_KEY = "google-webhook-key-unit-test";
const WEBSITE_KEY = "website-api-key-inst-a-0001";
const OTHER_WEBSITE_KEY = "website-api-key-inst-b-0002";

let now = new Date("2026-09-27T10:00:00.000Z");

beforeEach(() => {
  now = new Date("2026-09-27T10:00:00.000Z");
  state.h = createIntakeHarness({ now: () => now });
  state.payloads = [];
  state.rateAllowed = true;
  state.secretsByInstitution = {
    [INST]: {
      app_secret: APP_SECRET,
      page_access_token: PAGE_TOKEN,
      webhook_key: GOOGLE_KEY,
      api_key: WEBSITE_KEY,
    },
    [OTHER_INST]: { api_key: OTHER_WEBSITE_KEY, webhook_key: "other-google-key-0000" },
  };
});

function metaWebhook(leadgenId: string) {
  const rawBody = JSON.stringify({
    object: "page",
    entry: [
      {
        id: "PAGE-1",
        time: 1790503200,
        changes: [
          {
            field: "leadgen",
            value: { leadgen_id: leadgenId, page_id: "PAGE-1", form_id: "FORM-9", ad_id: "AD-3", created_time: 1790503200 },
          },
        ],
      },
    ],
  });
  const signatureHeader = "sha256=" + createHmac("sha256", APP_SECRET).update(rawBody).digest("hex");
  return { rawBody, signatureHeader };
}

const GRAPH_LEAD = {
  id: "LG-100",
  created_time: "2026-09-27T09:59:00+0000",
  form_id: "FORM-9",
  ad_id: "AD-3",
  adset_id: "ADSET-7",
  campaign_id: "CAMP-55",
  field_data: [
    { name: "full_name", values: ["Riya Shah"] },
    { name: "phone_number", values: ["+919876543210"] },
    { name: "email", values: ["riya@example.com"] },
  ],
};

function graphResponse(status: number, body: unknown) {
  return async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
}

describe("Meta Lead Ads (real processor, injected Graph)", () => {
  async function webhookThenReceipt(leadgenId = "LG-100") {
    const { processMetaLeadAdsWebhook } = await import("@/server/services/admissions/providers/meta-lead-ads");
    vi.stubGlobal("fetch", async () => {
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    });
    const outcome = await processMetaLeadAdsWebhook({ institutionId: INST, ...metaWebhook(leadgenId) });
    vi.unstubAllGlobals();
    expect(outcome).toMatchObject({ accepted: true, persisted: true, received: 1 });
    return [...state.h.receipts.values()].find((r) => r.external_lead_id === leadgenId)!;
  }

  it("valid webhook + Graph success creates one unassigned META lead (Admin-only initial visibility)", async () => {
    const { processMetaLeadAdsWebhook } = await import("@/server/services/admissions/providers/meta-lead-ads");
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: async () => GRAPH_LEAD }));
    const outcome = await processMetaLeadAdsWebhook({ institutionId: INST, ...metaWebhook("LG-100") });
    vi.unstubAllGlobals();
    expect(outcome).toMatchObject({ accepted: true, persisted: true, received: 1 });
    expect(state.h.leads).toHaveLength(1);
    expect(state.h.leads[0]).toMatchObject({
      source: "META_LEAD_ADS",
      mobile: "9876543210",
      external_form_or_campaign: "CAMP-55",
      assigned_to_user_id: null,
    });
    expect(state.h.assignments).toHaveLength(0);
    const receipt = [...state.h.receipts.values()][0]!;
    expect(receipt.receipt_ref).toMatchObject({
      leadgen_id: "LG-100",
      page_id: "PAGE-1",
      form_id: "FORM-9",
      ad_id: "AD-3",
      adset_id: "ADSET-7",
      campaign_id: "CAMP-55",
    });
    expect(receipt.form_or_campaign).toBe("CAMP-55");
    expect(JSON.stringify(receipt.receipt_ref)).not.toContain(PAGE_TOKEN);
  });

  it("missing page token is AUTH_ERROR; missing Graph campaign leaves form id attribution", async () => {
    const { processMetaLeadAdsWebhook, processMetaLeadReceipt } = await import(
      "@/server/services/admissions/providers/meta-lead-ads"
    );
    delete state.secretsByInstitution[INST]!.page_access_token;
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: async () => GRAPH_LEAD }));
    const outcome = await processMetaLeadAdsWebhook({ institutionId: INST, ...metaWebhook("LG-401") });
    vi.unstubAllGlobals();
    expect(outcome).toMatchObject({ accepted: true, persisted: true });
    const receipt = [...state.h.receipts.values()].find((r) => r.external_lead_id === "LG-401")!;
    expect(receipt.result).toBe("AUTH_ERROR");
    expect(state.h.leads).toHaveLength(0);

    state.secretsByInstitution[INST]!.page_access_token = PAGE_TOKEN;
    const graphNoCampaign = { ...GRAPH_LEAD, id: "LG-402", campaign_id: undefined, adset_id: undefined };
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: async () => graphNoCampaign }));
    await processMetaLeadAdsWebhook({ institutionId: INST, ...metaWebhook("LG-402") });
    vi.unstubAllGlobals();
    const withForm = [...state.h.receipts.values()].find((r) => r.external_lead_id === "LG-402")!;
    expect(withForm.form_or_campaign).toBe("FORM-9");
    expect(withForm.receipt_ref.campaign_id ?? null).toBeNull();
    expect(await processMetaLeadReceipt({ institutionId: INST, eventId: withForm.id, manual: false })).toMatchObject({
      result: "CREATED",
      replayed: true,
    });
  });

  it("an invalid signature is rejected before any receipt exists", async () => {
    const { processMetaLeadAdsWebhook } = await import("@/server/services/admissions/providers/meta-lead-ads");
    const { rawBody } = metaWebhook("LG-100");
    const outcome = await processMetaLeadAdsWebhook({ institutionId: INST, rawBody, signatureHeader: "sha256=00" });
    expect(outcome).toMatchObject({ accepted: false, status: 401 });
    expect(state.h.receipts.size).toBe(0);
  });

  const failures: Array<[string, () => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>, string, string]> = [
    ["Graph 500", graphResponse(500, { error: { code: 2 } }), "PROVIDER_ERROR", ""],
    ["Graph 429", graphResponse(429, {}), "RATE_LIMITED", ""],
    ["Graph rate-limit code", graphResponse(400, { error: { code: 4 } }), "RATE_LIMITED", ""],
    ["Graph malformed field_data", graphResponse(200, { field_data: { not: "array" } }), "PROVIDER_ERROR", "META_MALFORMED_LEAD_RESPONSE"],
  ];
  for (const [label, fetchImpl, expected, reason] of failures) {
    it(`${label}: retryable receipt, no lead; worker retry creates exactly once`, async () => {
      const { processMetaLeadReceipt } = await import("@/server/services/admissions/providers/meta-lead-ads");
      const receipt = await webhookThenReceipt();
      const failed = await processMetaLeadReceipt({ institutionId: INST, eventId: receipt.id, manual: false }, { fetchImpl });
      expect(failed.result).toBe(expected);
      if (reason) expect(failed.reason).toContain(reason);
      expect(failed.retryEligible).toBe(true);
      expect(state.h.leads).toHaveLength(0);

      const retried = await processMetaLeadReceipt(
        { institutionId: INST, eventId: receipt.id, manual: false },
        { fetchImpl: graphResponse(200, GRAPH_LEAD) },
      );
      expect(retried.result).toBe("CREATED");
      expect(state.h.leads).toHaveLength(1);
      expect(state.h.leads[0]?.assigned_to_user_id ?? null).toBeNull();
      expect(state.h.assignments).toHaveLength(0);
    });
  }

  it("Graph timeout is a retryable PROVIDER_TIMEOUT", async () => {
    const { processMetaLeadReceipt } = await import("@/server/services/admissions/providers/meta-lead-ads");
    const receipt = await webhookThenReceipt();
    expect(receipt.result).toBe("PROVIDER_ERROR");
    expect(receipt.error_summary).toBe("PROVIDER_TIMEOUT");
    const hanging = (_url: string, init: { signal: AbortSignal }) =>
      new Promise<never>((_, reject) => {
        init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    const result = await processMetaLeadReceipt(
      { institutionId: INST, eventId: receipt.id, manual: false },
      { fetchImpl: hanging, timeoutMs: 5 },
    );
    expect(result).toMatchObject({ result: "PROVIDER_ERROR", reason: "PROVIDER_TIMEOUT", retryEligible: true });
  });

  it("auth error needs an operator: the worker skips it, a manual retry recovers", async () => {
    const { processMetaLeadReceipt } = await import("@/server/services/admissions/providers/meta-lead-ads");
    const receipt = await webhookThenReceipt();
    const auth = await processMetaLeadReceipt(
      { institutionId: INST, eventId: receipt.id, manual: false },
      { fetchImpl: graphResponse(400, { error: { code: 190 } }) },
    );
    expect(auth).toMatchObject({ result: "AUTH_ERROR", needsReview: true });
    const skipped = await processMetaLeadReceipt(
      { institutionId: INST, eventId: receipt.id, manual: false },
      { fetchImpl: graphResponse(200, GRAPH_LEAD) },
    );
    expect(skipped.result).toBe("AUTH_ERROR");
    expect(state.h.leads).toHaveLength(0);
    const manual = await processMetaLeadReceipt(
      { institutionId: INST, eventId: receipt.id, manual: true },
      { fetchImpl: graphResponse(200, GRAPH_LEAD) },
    );
    expect(manual.result).toBe("CREATED");
  });

  it("a duplicate webhook stores one receipt and never creates a second lead", async () => {
    const { processMetaLeadAdsWebhook } = await import("@/server/services/admissions/providers/meta-lead-ads");
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: async () => GRAPH_LEAD }));
    await processMetaLeadAdsWebhook({ institutionId: INST, ...metaWebhook("LG-100") });
    await processMetaLeadAdsWebhook({ institutionId: INST, ...metaWebhook("LG-100") });
    vi.unstubAllGlobals();
    expect(state.h.receipts.size).toBe(1);
    expect(state.h.leads).toHaveLength(1);
    expect(state.h.assignments).toHaveLength(0);
  });

  it("crash after lead creation: stale reclaim resumes the same unassigned lead", async () => {
    const { processMetaLeadReceipt } = await import("@/server/services/admissions/providers/meta-lead-ads");
    const receipt = await webhookThenReceipt();
    state.h.faults.finalizeFailures = 2;
    await processMetaLeadReceipt(
      { institutionId: INST, eventId: receipt.id, manual: false },
      { fetchImpl: graphResponse(200, GRAPH_LEAD) },
    );
    expect(state.h.receipts.get(receipt.id)!.result).toBe("PROCESSING");
    expect(state.h.leads).toHaveLength(1);

    now = new Date(now.getTime() + 11 * 60_000);
    const recovered = await processMetaLeadReceipt(
      { institutionId: INST, eventId: receipt.id, manual: false },
      { fetchImpl: graphResponse(200, GRAPH_LEAD) },
    );
    expect(recovered).toMatchObject({ result: "CREATED", leadId: "lead-1", assignedToUserId: null });
    expect(state.h.leads).toHaveLength(1);
    expect(state.h.assignments).toHaveLength(0);
  });

  it("a webhook addressed to another institution never uses this institution's configuration", async () => {
    const { processMetaLeadAdsWebhook } = await import("@/server/services/admissions/providers/meta-lead-ads");
    const outcome = await processMetaLeadAdsWebhook({ institutionId: OTHER_INST, ...metaWebhook("LG-100") });
    expect(outcome).toMatchObject({ accepted: false, status: 401 });
    expect(state.h.receipts.size).toBe(0);
  });
});

/** Shape of a real Google Ads lead form webhook delivery. */
function googleLead(overrides: Record<string, unknown> = {}, columns?: unknown[]) {
  return {
    lead_id: "TeSter-123-ABCDEFGHIJKLMNOPQRSTUVWXYZ-abcdefghijklmnopqrstuvwxyz-0123456789-AaBbCcDdEe",
    api_version: "1.0",
    form_id: 40000000000,
    campaign_id: 12345678901,
    adgroup_id: 20000000000,
    creative_id: 30000000000,
    gcl_id: "TeSter-123-gclid",
    google_key: GOOGLE_KEY,
    is_test: false,
    lead_submit_time: "2026-09-27 09:58:10+05:30",
    user_column_data: columns ?? [
      { column_name: "Full Name", string_value: "Aarav Mehta", column_id: "FULL_NAME" },
      { column_name: "User Email", string_value: "aarav@example.com", column_id: "EMAIL" },
      { column_name: "User Phone", string_value: "+91 91234 56789", column_id: "PHONE_NUMBER" },
      { column_name: "Which programme are you interested in?", string_value: "MBA", column_id: "programme_of_interest" },
    ],
    ...overrides,
  };
}

describe("Google Ads lead forms (real processor, realistic payloads)", () => {
  async function send(payload: Record<string, unknown>, institutionId = INST) {
    const { processGoogleAdsLeadForm } = await import("@/server/services/admissions/providers/google-ads");
    return processGoogleAdsLeadForm({ institutionId, authHeader: null, webhookKeyHeader: null, payload });
  }

  it("FULL_NAME / EMAIL / PHONE_NUMBER + custom programme question create one GOOGLE_ADS lead", async () => {
    const outcome = await send(googleLead());
    expect(outcome).toMatchObject({ accepted: true, persisted: true, result: { result: "CREATED" } });
    const payload = state.payloads[0]!;
    expect(payload).toMatchObject({
      provider: "GOOGLE_ADS_LEAD_FORMS",
      idempotencyKey: `google_ads:${googleLead().lead_id}`,
      externalLeadId: googleLead().lead_id,
      source: "GOOGLE_ADS",
      firstName: "Aarav",
      lastName: "Mehta",
      email: "aarav@example.com",
      programmeCode: "MBA",
      isTest: false,
    });
    expect(state.h.leads[0]).toMatchObject({ source: "GOOGLE_ADS", mobile: "9123456789" });
    const stored = JSON.stringify([...state.h.receipts.values()]);
    expect(stored).not.toContain(GOOGLE_KEY);
  });

  it("FIRST_NAME + LAST_NAME columns map without FULL_NAME", async () => {
    await send(
      googleLead({ lead_id: "LEAD-FN-1" }, [
        { column_name: "First Name", string_value: "Meera", column_id: "FIRST_NAME" },
        { column_name: "Last Name", string_value: "Iyer", column_id: "LAST_NAME" },
        { column_name: "User Phone", string_value: "9000000123", column_id: "PHONE_NUMBER" },
      ]),
    );
    expect(state.payloads[0]).toMatchObject({ firstName: "Meera", lastName: "Iyer", mobile: "9000000123" });
    expect(state.h.leads).toHaveLength(1);
  });

  it("wrong or missing google_key is 401 and never becomes a receipt", async () => {
    expect(await send(googleLead({ google_key: "wrong-key-wrong-key-wrong" }))).toMatchObject({ accepted: false, status: 401 });
    expect(await send(googleLead({ google_key: undefined }))).toMatchObject({ accepted: false, status: 401 });
    expect(await send(googleLead(), OTHER_INST)).toMatchObject({ accepted: false, status: 401 });
    expect(state.h.receipts.size).toBe(0);
  });

  it("duplicate lead_id replays; same mobile from Meta is a DUPLICATE with the Meta source kept", async () => {
    await state.h.engine.process({
      institutionId: INST,
      provider: "META_LEAD_ADS",
      integrationId: INTEGRATION,
      idempotencyKey: "meta:LG-7",
      externalLeadId: "LG-7",
      source: "META_LEAD_ADS",
      firstName: "Aarav",
      lastName: "Mehta",
      mobile: "9123456789",
      email: null,
    });
    const first = await send(googleLead());
    const again = await send(googleLead());
    expect(first).toMatchObject({ result: { result: "DUPLICATE" } });
    expect(again).toMatchObject({ result: { result: "DUPLICATE", replayed: true } });
    expect(state.h.leads).toHaveLength(1);
    expect(state.h.leads[0]!.source).toBe("META_LEAD_ADS");
    expect(state.h.assignments).toHaveLength(0);
  });

  it("is_test deliveries become TEST_EVENT receipts and never create leads", async () => {
    const outcome = await send(googleLead({ is_test: true }));
    expect(outcome).toMatchObject({ accepted: true, result: { result: "TEST_EVENT" } });
    expect(state.payloads[0]!.idempotencyKey).toMatch(/^google_ads:test:/);
    expect(state.h.leads).toHaveLength(0);
  });

  it("malformed user_column_data or missing lead_id is 400 without a receipt", async () => {
    expect(await send(googleLead({ user_column_data: { bad: true } }))).toMatchObject({ accepted: false, status: 400 });
    expect(await send(googleLead({ lead_id: "" }))).toMatchObject({ accepted: false, status: 400 });
    expect(state.h.receipts.size).toBe(0);
  });
});

describe("Website lead API (real route + processor)", () => {
  async function post(
    body: unknown,
    headers: Record<string, string> = { "x-issm-lead-key": WEBSITE_KEY },
    institutionId = INST,
  ) {
    const { POST } = await import("@/app/api/public/admissions/leads/[institutionId]/route");
    const text = typeof body === "string" ? body : JSON.stringify(body);
    const res = await POST(
      new Request(`http://localhost/api/public/admissions/leads/${institutionId}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9", ...headers },
        body: text,
      }),
      { params: Promise.resolve({ institutionId }) },
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  const lead = { full_name: "Kabir Rao", mobile: "9812345678", email: "kabir@example.com", request_id: "web-1" };

  it("a valid request creates a WEBSITE lead (201)", async () => {
    const res = await post(lead);
    expect(res).toMatchObject({ status: 201, body: { ok: true, result: "CREATED" } });
    expect(state.h.leads[0]).toMatchObject({ source: "WEBSITE" });
  });

  it("invalid key (header or bearer) is 401 without a receipt", async () => {
    expect((await post(lead, { "x-issm-lead-key": "nope" })).status).toBe(401);
    expect((await post(lead, { authorization: "Bearer nope" })).status).toBe(401);
    expect((await post(lead, {})).status).toBe(401);
    expect(state.h.receipts.size).toBe(0);
  });

  it("oversized, non-object and malformed bodies are rejected", async () => {
    expect((await post({ ...lead, message: "x".repeat(40 * 1024) })).status).toBe(413);
    expect((await post([lead])).status).toBe(400);
    expect((await post('"just a string"')).status).toBe(400);
    expect((await post("{not json")).status).toBe(400);
    expect(state.h.receipts.size).toBe(0);
  });

  it("an unknown programme is a 400 held for mapping, not a lead", async () => {
    state.h.faults.programme = { ok: false, reason: "UNKNOWN_PROGRAMME" };
    const res = await post({ ...lead, programme: "PHD-XYZ" });
    expect(res).toMatchObject({ status: 400, body: { result: "INVALID", reason: "UNKNOWN_PROGRAMME" } });
    expect(state.h.leads).toHaveLength(0);
  });

  it("a duplicate person never discloses the existing lead id", async () => {
    await post(lead);
    const res = await post({ ...lead, request_id: "web-2" });
    expect(res).toMatchObject({ status: 200, body: { ok: true, result: "DUPLICATE" } });
    expect(res.body.leadId).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain("lead-1");
  });

  it("rate limiting returns 429 before any work", async () => {
    state.rateAllowed = false;
    expect((await post(lead)).status).toBe(429);
    expect(state.h.receipts.size).toBe(0);
  });

  it("the same request id replays one receipt; without an id the content hash dedupes", async () => {
    await post(lead);
    await post(lead);
    expect(state.h.receipts.size).toBe(1);
    const { request_id: _drop, ...noId } = lead;
    void _drop;
    await post({ ...noId, mobile: "9800000001", email: "n1@example.com" });
    await post({ ...noId, mobile: "9800000001", email: "n1@example.com" });
    expect(state.h.receipts.size).toBe(2);
    expect([...state.h.receipts.values()][1]!.idempotency_key).toMatch(/^website:auto:[0-9a-f]{40}$/);
    expect(state.h.leads).toHaveLength(2);
  });

  it("cross-institution spoof: institution A's key cannot post into institution B", async () => {
    const res = await post(lead, { "x-issm-lead-key": WEBSITE_KEY }, OTHER_INST);
    expect(res.status).toBe(401);
    expect(state.h.receipts.size).toBe(0);
  });

  it("returns privacy-safe receipt acknowledgement fields on create", async () => {
    const res = await post({ ...lead, request_id: "web-ack-1" });
    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(res.body.contract_version).toBeTruthy();
    expect(res.body.receipt_id || res.body.ack_status || res.body.message).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain(WEBSITE_KEY);
  });

  it("rejects explicit consent denial and ignores privileged body overrides", async () => {
    const denied = await post({
      ...lead,
      request_id: "web-consent-deny",
      consent_given: false,
    });
    expect(denied).toMatchObject({ status: 400, body: { reason: "CONSENT_REQUIRED" } });
    expect(state.h.leads).toHaveLength(0);

    const spoof = await post({
      ...lead,
      request_id: "web-spoof-source",
      source: "META_LEAD_ADS",
      institution_id: OTHER_INST,
      assigned_to_user_id: "hacker",
      utm_source: "google",
      gclid: "gclid-test-1",
      form_id: "2313",
      consent_given: true,
    });
    expect(spoof.status).toBe(201);
    expect(state.h.leads[0]).toMatchObject({ source: "WEBSITE" });
    const receipt = [...state.h.receipts.values()].find((r) => r.external_lead_id === "web-spoof-source");
    expect(receipt?.receipt_ref).toMatchObject({
      utm_source: "google",
      gclid: "gclid-test-1",
      form_id: "2313",
      consent_state: "granted",
    });
    expect(state.payloads.at(-1)?.preferredAssigneeId ?? null).toBeNull();
  });

  it("accepts Forminator-shaped payloads with default field aliases", async () => {
    const res = await post({
      request_id: "forminator-2313-entry-9",
      "name-1": "Meera Iyer",
      "email-1": "meera@example.com",
      "phone-2": "9822001122",
      "select-1": "MBA",
      "checkbox-1[]": "consent text",
      form_id: "2313",
      current_url: "https://issm.in/",
    });
    expect(res).toMatchObject({ status: 201, body: { ok: true, result: "CREATED" } });
    expect(state.h.leads[0]).toMatchObject({
      source: "WEBSITE",
      mobile: "9822001122",
      email: "meera@example.com",
    });
  });
});

describe("Excel / CSV import confirm", () => {
  it("confirm atomically claims PREVIEWED → IMPORTING, so a double submit is rejected", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/server/services/admissions/lead-import.ts", "utf8").replace(/\r\n/g, "\n");
    const chunks = readFileSync("src/server/services/admissions/lead-import-chunks.ts", "utf8").replace(
      /\r\n/g,
      "\n",
    );
    expect(source).toMatch(
      /\.update\(\{\s*status: "IMPORTING",[\s\S]*?\}\)\s*\.eq\("id", batch\.id\)\s*\.eq\("institution_id", institutionId\)\s*\.eq\("status", "PREVIEWED"\)\s*\.is\("archived_at", null\)\s*\.select\("id"\)/,
    );
    expect(chunks).toContain("admissions_bulk_import_process_valid_chunk");
    expect(chunks).toContain("LEAD_IMPORT_CHUNK_SIZE = 2000");
    expect(source.match(/rejectOverLimit: true/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("double-confirming the same rows through the intake creates and assigns once", async () => {
    const row = (n: number, mobile: string) => ({
      institutionId: INST,
      provider: "MANUAL_IMPORT" as const,
      idempotencyKey: `import:batch-1:${n}`,
      externalLeadId: `import:batch-1:${n}`,
      source: "MANUAL_IMPORT" as const,
      firstName: `Row${n}`,
      lastName: "Lead",
      mobile,
      email: null,
    });
    const rows = [row(2, "9700000001"), row(3, "9700000002"), row(4, "9700000001")];
    await Promise.all([
      (async () => {
        for (const r of rows) await state.h.engine.process(r);
      })(),
      (async () => {
        for (const r of rows) await state.h.engine.process(r);
      })(),
    ]);
    expect(state.h.leads).toHaveLength(2);
    expect(state.h.assignments).toHaveLength(0);
    expect(state.h.receipts.size).toBe(3);
  });
});

describe("Google Sheets cursor (rows 1–10, row 6 fails)", () => {
  const header = ["Name", "Phone", "Email"];
  const dataRows = Array.from({ length: 10 }, (_, i) => [`Lead ${i + 1}`, `98000000${String(i + 10)}`, ""]);

  async function sync(
    lastProcessedRow: number,
    intake: (payload: AdmissionLeadIntakePayload) => Promise<AdmissionLeadIntakeResult>,
  ) {
    const { processGoogleSheetRows } = await import("@/lib/admissions/google-sheets-rows");
    const startRow = Math.max(2, lastProcessedRow + 1);
    return processGoogleSheetRows({
      institutionId: INST,
      integrationId: INTEGRATION,
      spreadsheetId: "SHEET-1",
      sheetName: "Leads",
      header,
      dataRows: dataRows.slice(startRow - 2),
      startRow,
      lastProcessedRow,
      mappings: [
        { external_field: "Name", issm_field: "full_name" },
        { external_field: "Phone", issm_field: "mobile" },
        { external_field: "Email", issm_field: "email" },
      ],
      defaultSource: "GOOGLE_SHEETS",
      intake,
      now: () => now,
    });
  }

  it("a temporarily failed row keeps a durable receipt; the cursor passes it and the worker retries it", async () => {
    const outcome = await sync(1, async (payload) => {
      if (payload.idempotencyKey.endsWith(":7")) state.h.faults.resolveFailures = 1;
      return state.h.engine.process(payload);
    });
    expect(outcome.stoppedEarly).toBe(false);
    expect(outcome.created).toBe(9);
    expect(outcome.failed).toBe(1);
    expect(outcome.durableCursor).toBe(11);
    const failed = [...state.h.receipts.values()].find((r) => r.idempotency_key === "sheet:SHEET-1:Leads:7")!;
    expect(failed).toMatchObject({ result: "FAILED", retry_eligible: true });

    const { payloadFromSafeRetry } = await import("@/server/services/admissions/intake/engine");
    const retried = await state.h.engine.process(payloadFromSafeRetry(failed)!);
    expect(retried.result).toBe("CREATED");
    expect(state.h.leads).toHaveLength(10);
  }, 180_000);

  it("a row whose receipt was not persisted stops the cursor before it; restart has no duplicates", async () => {
    let dbDown = true;
    const first = await sync(1, async (payload) => {
      if (dbDown && payload.idempotencyKey.endsWith(":7")) {
        return {
          result: "FAILED",
          leadId: null,
          existingLeadId: null,
          reason: "RECEIPT_PERSIST_FAILED",
          errorCategory: "INTERNAL_ERROR",
          source: null,
          externalLeadId: payload.externalLeadId ?? null,
          intakeEventId: null,
          assignmentMode: null,
          assignedToUserId: null,
          retryEligible: true,
        };
      }
      return state.h.engine.process(payload);
    });
    expect(first).toMatchObject({ stoppedEarly: true, created: 5, durableCursor: 6 });
    expect(state.h.receipts.size).toBe(5);

    dbDown = false;
    const second = await sync(first.durableCursor, (payload) => state.h.engine.process(payload));
    expect(second).toMatchObject({ stoppedEarly: false, created: 5, durableCursor: 11 });

    const replayAll = await sync(1, (payload) => state.h.engine.process(payload));
    expect(replayAll.created).toBe(10); // replays of CREATED receipts
    expect(state.h.leads).toHaveLength(10);
    expect(state.h.assignments).toHaveLength(0);
    expect(state.h.receipts.size).toBe(10);
  }, 180_000);

  it("blank rows advance the cursor without creating receipts", async () => {
    const { processGoogleSheetRows } = await import("@/lib/admissions/google-sheets-rows");
    const outcome = await processGoogleSheetRows({
      institutionId: INST,
      integrationId: INTEGRATION,
      spreadsheetId: "SHEET-1",
      sheetName: "Leads",
      header,
      dataRows: [["", " ", ""], ["Lead A", "9811111111", ""]],
      startRow: 2,
      lastProcessedRow: 1,
      mappings: [
        { external_field: "Name", issm_field: "full_name" },
        { external_field: "Phone", issm_field: "mobile" },
      ],
      defaultSource: "GOOGLE_SHEETS",
      intake: (payload) => state.h.engine.process(payload),
    });
    expect(outcome.durableCursor).toBe(3);
    expect(state.h.receipts.size).toBe(1);
  });
});
