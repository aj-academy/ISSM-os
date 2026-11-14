import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  buildGoogleAdsReceiptRef,
  parseGoogleAdsLeadPayload,
  resolveGoogleAdsFormOrCampaign,
} from "@/lib/admissions/google-ads-payload";
import {
  GOOGLE_CONVERSION_FEEDBACK_DEFAULT,
  GOOGLE_CONVERSION_TRANSPORT,
  buildCrmDerivedGoogleAdsCampaignRow,
  buildGoogleConversionEventId,
  computeGoogleAdsCostPerLead,
  decideGoogleConversionEnqueue,
  isGoogleAdsApiRunnable,
  parseGoogleAdsConnectionConfig,
  parseGoogleAdsReportingConfig,
  parseGoogleConversionFeedbackConfig,
} from "@/lib/admissions/google-ads-api";

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

function samplePayload(overrides: Record<string, unknown> = {}) {
  return {
    lead_id: "LEAD-1",
    api_version: "1.0",
    form_id: 111,
    campaign_id: 222,
    adgroup_id: 333,
    creative_id: 444,
    gcl_id: "gclid-abc",
    gbraid: "gbraid-1",
    wbraid: "wbraid-1",
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: "mba-spring",
    google_key: "secret-key-value",
    is_test: false,
    lead_submit_time: "2026-11-11 10:00:00+05:30",
    user_column_data: [
      { column_id: "FULL_NAME", column_name: "Full Name", string_value: "Aarav Mehta" },
      { column_id: "EMAIL", column_name: "User Email", string_value: "aarav@example.com" },
      { column_id: "PHONE_NUMBER", column_name: "User Phone", string_value: "+91 91234 56789" },
    ],
    ...overrides,
  };
}

describe("Google Ads lead form attribution", () => {
  it("parses click ids and utm without storing google_key on receipt_ref", () => {
    const parsed = parseGoogleAdsLeadPayload(samplePayload());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.gbraid).toBe("gbraid-1");
    expect(parsed.wbraid).toBe("wbraid-1");
    expect(parsed.utmCampaign).toBe("mba-spring");
    const ref = buildGoogleAdsReceiptRef(parsed);
    expect(ref).toMatchObject({
      lead_id: "LEAD-1",
      campaign_id: "222",
      adgroup_id: "333",
      creative_id: "444",
      gcl_id: "gclid-abc",
      gbraid: "gbraid-1",
      wbraid: "wbraid-1",
      utm_source: "google",
    });
    expect(JSON.stringify(ref)).not.toContain("secret-key-value");
    expect(resolveGoogleAdsFormOrCampaign({ campaignId: parsed.campaignId, formId: parsed.formId })).toBe(
      "222",
    );
  });

  it("does not invent missing campaign or click ids", () => {
    const parsed = parseGoogleAdsLeadPayload(
      samplePayload({
        campaign_id: undefined,
        gcl_id: undefined,
        gbraid: undefined,
        wbraid: undefined,
        utm_source: undefined,
        utm_medium: undefined,
        utm_campaign: undefined,
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.campaignId).toBeNull();
    expect(parsed.gclId).toBeNull();
    expect(buildGoogleAdsReceiptRef(parsed).campaign_id).toBeNull();
    expect(resolveGoogleAdsFormOrCampaign({ campaignId: null, formId: parsed.formId })).toBe("111");
  });

  it("processor persists enriched receipt_ref helpers", () => {
    const src = read("src/server/services/admissions/providers/google-ads.ts");
    expect(src).toContain("buildGoogleAdsReceiptRef");
    expect(src).toContain("googleAdsAttributionMetadata");
    expect(src).not.toMatch(/receiptRef:[\s\S]*google_key/);
  });
});

describe("Google Ads API / reporting / conversion gates", () => {
  it("keeps Ads API and reporting disabled by default", () => {
    expect(isGoogleAdsApiRunnable(parseGoogleAdsConnectionConfig({}))).toBe(false);
    expect(parseGoogleAdsReportingConfig({}).enabled).toBe(false);
    const row = buildCrmDerivedGoogleAdsCampaignRow({
      campaignId: "222",
      dateStart: "2026-11-01",
      dateEnd: "2026-11-11",
      leadCount: 5,
    });
    expect(row.sources.crmLeadCount).toBe("CRM_DERIVED");
    expect(row.sources.spend).toBe("UNAVAILABLE");
    expect(computeGoogleAdsCostPerLead(100, 4)).toEqual({ value: 25, source: "CALCULATED" });
  });

  it("conversion feedback prefers Data Manager and requires consent + click id", () => {
    expect(GOOGLE_CONVERSION_FEEDBACK_DEFAULT.enabled).toBe(false);
    expect(GOOGLE_CONVERSION_FEEDBACK_DEFAULT.transport).toBe(GOOGLE_CONVERSION_TRANSPORT);
    expect(
      decideGoogleConversionEnqueue({
        config: GOOGLE_CONVERSION_FEEDBACK_DEFAULT,
        eventName: "LEAD_SUBMITTED",
        institutionId: "inst",
        externalLeadId: "LEAD-1",
        consentGranted: true,
        gclId: "gclid",
      }).ok,
    ).toBe(false);

    const enabled = parseGoogleConversionFeedbackConfig({
      google_conversion_feedback_enabled: true,
      google_conversion_action_id: "actions/123",
      google_conversion_require_consent: true,
    });
    expect(
      decideGoogleConversionEnqueue({
        config: enabled,
        eventName: "LEAD_SUBMITTED",
        institutionId: "inst",
        externalLeadId: "LEAD-1",
        consentGranted: false,
        gclId: "gclid",
      }),
    ).toMatchObject({ ok: false, reason: "CONVERSION_CONSENT_REQUIRED" });
    expect(
      decideGoogleConversionEnqueue({
        config: enabled,
        eventName: "LEAD_SUBMITTED",
        institutionId: "inst",
        externalLeadId: "LEAD-1",
        consentGranted: true,
      }),
    ).toMatchObject({ ok: false, reason: "CONVERSION_CLICK_ID_MISSING" });

    const ok = decideGoogleConversionEnqueue({
      config: enabled,
      eventName: "LEAD_SUBMITTED",
      institutionId: "inst",
      externalLeadId: "LEAD-1",
      consentGranted: true,
      gclId: "gclid",
    });
    expect(ok).toEqual({
      ok: true,
      transport: GOOGLE_CONVERSION_TRANSPORT,
      eventId: buildGoogleConversionEventId({
        institutionId: "inst",
        eventName: "LEAD_SUBMITTED",
        externalLeadId: "LEAD-1",
      }),
    });
  });

  it("server provider does not call Google endpoints", () => {
    const src = read("src/server/services/admissions/providers/google-ads-api.ts");
    expect(src).toContain("Data Manager transport not activated");
    expect(src).not.toMatch(/googleads\.googleapis\.com|oauth2\.googleapis\.com/);
  });
});
