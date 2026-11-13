import "server-only";

import {
  buildCrmDerivedCampaignRow,
  isMetaCampaignReportingRunnable,
  parseMetaCampaignReportingConfig,
  type MetaCampaignReportRow,
} from "@/lib/admissions/meta-campaign-reporting";

/**
 * Secure Meta campaign reporting entrypoint.
 *
 * Insights API fetch remains disabled until Meta permissions/credentials are
 * approved. CRM-derived lead counts may be returned and are explicitly labeled.
 */
export async function listMetaCampaignReport(input: {
  institutionId: string;
  integrationConfig: unknown;
  dateStart: string;
  dateEnd: string;
  crmLeadCountsByCampaign: Record<string, number>;
}): Promise<
  | { ok: false; reason: "META_INSIGHTS_DISABLED" | "META_AD_ACCOUNT_MISSING" }
  | { ok: true; mode: "CRM_DERIVED_ONLY"; rows: MetaCampaignReportRow[] }
> {
  const config = parseMetaCampaignReportingConfig(input.integrationConfig);
  if (!config.enabled) {
    return { ok: false, reason: "META_INSIGHTS_DISABLED" };
  }
  if (!isMetaCampaignReportingRunnable(config)) {
    return { ok: false, reason: "META_AD_ACCOUNT_MISSING" };
  }

  // Live Insights fetch intentionally not implemented until approved.
  // Surface CRM-derived counts only, labeled as CRM_DERIVED.
  const rows = Object.entries(input.crmLeadCountsByCampaign).map(([campaignId, leadCount]) =>
    buildCrmDerivedCampaignRow({
      campaignId,
      dateStart: input.dateStart,
      dateEnd: input.dateEnd,
      leadCount,
    }),
  );
  return { ok: true, mode: "CRM_DERIVED_ONLY", rows };
}
