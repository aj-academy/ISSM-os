/**
 * Meta campaign reporting contract — distinguishes Meta Insights API values
 * from CRM-derived estimates. Reporting stays disabled until Meta permissions
 * and credentials are approved. Pure helpers only (no network).
 */

export type MetaCampaignReportSource = "META_INSIGHTS" | "CRM_DERIVED" | "UNAVAILABLE";

export type MetaCampaignReportRow = {
  campaignId: string;
  campaignName: string | null;
  status: string | null;
  spend: number | null;
  currency: string | null;
  leads: number | null;
  costPerLead: number | null;
  dateStart: string;
  dateEnd: string;
  /** Where each metric originated. */
  sources: {
    identity: MetaCampaignReportSource;
    status: MetaCampaignReportSource;
    spend: MetaCampaignReportSource;
    leads: MetaCampaignReportSource;
    costPerLead: MetaCampaignReportSource;
  };
};

export type MetaCampaignReportingConfig = {
  /** Master switch — must be explicitly true before Insights fetches. */
  enabled: boolean;
  adAccountId: string | null;
};

export const META_CAMPAIGN_REPORTING_DEFAULT: MetaCampaignReportingConfig = {
  enabled: false,
  adAccountId: null,
};

export function parseMetaCampaignReportingConfig(raw: unknown): MetaCampaignReportingConfig {
  const cfg = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const adAccountId =
    typeof cfg.meta_ad_account_id === "string" && cfg.meta_ad_account_id.trim()
      ? cfg.meta_ad_account_id.trim()
      : null;
  return {
    enabled: cfg.meta_insights_reporting_enabled === true,
    adAccountId,
  };
}

export function isMetaCampaignReportingRunnable(config: MetaCampaignReportingConfig) {
  return config.enabled === true && Boolean(config.adAccountId);
}

/** CRM-only estimate from intake receipts / leads — never labeled as Meta Insights. */
export function buildCrmDerivedCampaignRow(input: {
  campaignId: string;
  dateStart: string;
  dateEnd: string;
  leadCount: number;
}): MetaCampaignReportRow {
  return {
    campaignId: input.campaignId,
    campaignName: null,
    status: null,
    spend: null,
    currency: null,
    leads: input.leadCount,
    costPerLead: null,
    dateStart: input.dateStart,
    dateEnd: input.dateEnd,
    sources: {
      identity: "CRM_DERIVED",
      status: "UNAVAILABLE",
      spend: "UNAVAILABLE",
      leads: "CRM_DERIVED",
      costPerLead: "UNAVAILABLE",
    },
  };
}

export function computeCostPerLead(spend: number | null, leads: number | null): number | null {
  if (spend == null || leads == null || leads <= 0 || !Number.isFinite(spend)) return null;
  return spend / leads;
}
