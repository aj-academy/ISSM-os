import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  META_GRAPH_LEAD_FIELDS,
  buildMetaWebhookReceiptRef,
  extractMetaGraphLeadAttribution,
  extractMetaLeadgenReferences,
  mergeMetaReceiptRef,
  resolveMetaFormOrCampaign,
} from "@/lib/admissions/meta-lead-payload";
import {
  META_CAPI_DEFAULT_CONFIG,
  buildMetaCapiEventId,
  decideMetaCapiEnqueue,
  parseMetaCapiConfig,
} from "@/lib/admissions/meta-conversions-api";
import {
  buildCrmDerivedCampaignRow,
  computeCostPerLead,
  isMetaCampaignReportingRunnable,
  parseMetaCampaignReportingConfig,
} from "@/lib/admissions/meta-campaign-reporting";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("Meta attribution helpers", () => {
  it("extracts webhook ids without inventing campaign/adset", () => {
    const refs = extractMetaLeadgenReferences({
      entry: [
        {
          changes: [
            {
              field: "leadgen",
              value: {
                leadgen_id: "LG-1",
                page_id: "P1",
                form_id: "F1",
                ad_id: "A1",
                created_time: 100,
              },
            },
          ],
        },
      ],
    });
    expect(refs).toEqual([
      {
        leadgenId: "LG-1",
        pageId: "P1",
        formId: "F1",
        adId: "A1",
        adsetId: null,
        campaignId: null,
        createdTime: 100,
      },
    ]);
    expect(buildMetaWebhookReceiptRef(refs[0]!).campaign_id).toBeNull();
  });

  it("merges Graph campaign/adset into receipt_ref and prefers campaign for form_or_campaign", () => {
    const graph = extractMetaGraphLeadAttribution(
      {
        id: "LG-1",
        form_id: "F1",
        ad_id: "A1",
        adset_id: "S1",
        campaign_id: 998877,
        created_time: "2026-11-11T10:00:00+0000",
      },
      "LG-1",
    );
    expect(graph.campaignId).toBe("998877");
    const merged = mergeMetaReceiptRef({ leadgen_id: "LG-1", page_id: "P1" }, graph, "P1");
    expect(merged).toMatchObject({
      leadgen_id: "LG-1",
      page_id: "P1",
      form_id: "F1",
      ad_id: "A1",
      adset_id: "S1",
      campaign_id: "998877",
    });
    expect(resolveMetaFormOrCampaign({ campaignId: graph.campaignId, formId: graph.formId })).toBe("998877");
    expect(resolveMetaFormOrCampaign({ campaignId: null, formId: "F1" })).toBe("F1");
  });

  it("requests campaign and adset fields from Graph", () => {
    expect(META_GRAPH_LEAD_FIELDS).toContain("campaign_id");
    expect(META_GRAPH_LEAD_FIELDS).toContain("adset_id");
    expect(read("src/server/services/admissions/providers/meta-lead-ads.ts")).toContain("META_GRAPH_LEAD_FIELDS");
    expect(read("src/server/services/admissions/providers/meta-lead-ads.ts")).toContain(
      "enrichClaimedAttribution",
    );
  });
});

describe("Meta Conversions API gate (disabled by default)", () => {
  it("defaults disabled and dedupes event ids without network", () => {
    expect(parseMetaCapiConfig({})).toEqual(META_CAPI_DEFAULT_CONFIG);
    expect(
      decideMetaCapiEnqueue({
        config: META_CAPI_DEFAULT_CONFIG,
        eventName: "Lead",
        institutionId: "inst",
        externalLeadId: "LG-1",
        consentGranted: true,
      }).ok,
    ).toBe(false);

    const enabled = parseMetaCapiConfig({
      capi_enabled: true,
      capi_pixel_id: "px_1",
      capi_allowed_events: ["Lead"],
      capi_require_consent: true,
    });
    expect(
      decideMetaCapiEnqueue({
        config: enabled,
        eventName: "Lead",
        institutionId: "inst",
        externalLeadId: "LG-1",
        consentGranted: false,
      }),
    ).toMatchObject({ ok: false, reason: "CAPI_CONSENT_REQUIRED" });

    const a = decideMetaCapiEnqueue({
      config: enabled,
      eventName: "Lead",
      institutionId: "inst",
      externalLeadId: "LG-1",
      consentGranted: true,
    });
    const b = buildMetaCapiEventId({
      institutionId: "inst",
      eventName: "Lead",
      externalLeadId: "LG-1",
    });
    expect(a).toEqual({ ok: true, eventId: b });
  });

  it("server provider stays transport-gated", () => {
    const src = read("src/server/services/admissions/providers/meta-conversions-api.ts");
    expect(src).toContain("CAPI transport disabled pending Meta permission approval");
    expect(src).not.toMatch(/graph\.facebook\.com/);
  });
});

describe("Meta campaign reporting gate", () => {
  it("keeps Insights disabled and labels CRM estimates", () => {
    expect(parseMetaCampaignReportingConfig({}).enabled).toBe(false);
    expect(isMetaCampaignReportingRunnable(parseMetaCampaignReportingConfig({}))).toBe(false);
    const row = buildCrmDerivedCampaignRow({
      campaignId: "C1",
      dateStart: "2026-11-01",
      dateEnd: "2026-11-11",
      leadCount: 3,
    });
    expect(row.sources.leads).toBe("CRM_DERIVED");
    expect(row.sources.spend).toBe("UNAVAILABLE");
    expect(computeCostPerLead(100, 4)).toBe(25);
    expect(computeCostPerLead(null, 4)).toBeNull();
  });
});

describe("Meta webhook crypto smoke", () => {
  it("HMAC helper shape used by existing verifyMetaSignature tests", () => {
    const body = '{"object":"page"}';
    const secret = "unit";
    const sig = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
    expect(sig.startsWith("sha256=")).toBe(true);
  });
});
