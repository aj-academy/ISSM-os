/**
 * Google Ads API connection + reporting + Data Manager conversion gates.
 * Pure helpers only — no network I/O. Live operations stay disabled until
 * OAuth credentials, customer access, and product approval are confirmed.
 */

export type GoogleAdsConnectionConfig = {
  /** Master switch for Ads API reads (reporting). */
  apiEnabled: boolean;
  /** OAuth client configured in Integration Hub secrets (presence flag only). */
  oauthConfigured: boolean;
  /** Google Ads customer id (digits, no dashes required in storage). */
  customerId: string | null;
  /** Optional manager (MCC) customer id. */
  loginCustomerId: string | null;
};

export const GOOGLE_ADS_CONNECTION_DEFAULT: GoogleAdsConnectionConfig = {
  apiEnabled: false,
  oauthConfigured: false,
  customerId: null,
  loginCustomerId: null,
};

export function parseGoogleAdsConnectionConfig(raw: unknown): GoogleAdsConnectionConfig {
  const cfg = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const customerId =
    typeof cfg.google_ads_customer_id === "string" && cfg.google_ads_customer_id.trim()
      ? cfg.google_ads_customer_id.replace(/-/g, "").trim()
      : null;
  const loginCustomerId =
    typeof cfg.google_ads_login_customer_id === "string" && cfg.google_ads_login_customer_id.trim()
      ? cfg.google_ads_login_customer_id.replace(/-/g, "").trim()
      : null;
  return {
    apiEnabled: cfg.google_ads_api_enabled === true,
    oauthConfigured: cfg.google_ads_oauth_configured === true,
    customerId,
    loginCustomerId,
  };
}

export function isGoogleAdsApiRunnable(config: GoogleAdsConnectionConfig) {
  return config.apiEnabled === true && config.oauthConfigured === true && Boolean(config.customerId);
}

export type GoogleAdsMetricSource =
  | "GOOGLE_ADS_API"
  | "CRM_DERIVED"
  | "CALCULATED"
  | "UNAVAILABLE";

export type GoogleAdsCampaignReportRow = {
  campaignId: string;
  campaignName: string | null;
  status: string | null;
  impressions: number | null;
  clicks: number | null;
  spend: number | null;
  currency: string | null;
  conversions: number | null;
  costPerLead: number | null;
  crmLeadCount: number | null;
  dateStart: string;
  dateEnd: string;
  sources: {
    identity: GoogleAdsMetricSource;
    status: GoogleAdsMetricSource;
    impressions: GoogleAdsMetricSource;
    clicks: GoogleAdsMetricSource;
    spend: GoogleAdsMetricSource;
    conversions: GoogleAdsMetricSource;
    costPerLead: GoogleAdsMetricSource;
    crmLeadCount: GoogleAdsMetricSource;
  };
};

export type GoogleAdsReportingConfig = {
  enabled: boolean;
};

export function parseGoogleAdsReportingConfig(raw: unknown): GoogleAdsReportingConfig {
  const cfg = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { enabled: cfg.google_ads_reporting_enabled === true };
}

export function buildCrmDerivedGoogleAdsCampaignRow(input: {
  campaignId: string;
  dateStart: string;
  dateEnd: string;
  leadCount: number;
}): GoogleAdsCampaignReportRow {
  return {
    campaignId: input.campaignId,
    campaignName: null,
    status: null,
    impressions: null,
    clicks: null,
    spend: null,
    currency: null,
    conversions: null,
    costPerLead: null,
    crmLeadCount: input.leadCount,
    dateStart: input.dateStart,
    dateEnd: input.dateEnd,
    sources: {
      identity: "CRM_DERIVED",
      status: "UNAVAILABLE",
      impressions: "UNAVAILABLE",
      clicks: "UNAVAILABLE",
      spend: "UNAVAILABLE",
      conversions: "UNAVAILABLE",
      costPerLead: "UNAVAILABLE",
      crmLeadCount: "CRM_DERIVED",
    },
  };
}

export function computeGoogleAdsCostPerLead(
  spend: number | null,
  leads: number | null,
): { value: number | null; source: GoogleAdsMetricSource } {
  if (spend == null || leads == null || leads <= 0 || !Number.isFinite(spend)) {
    return { value: null, source: "UNAVAILABLE" };
  }
  return { value: spend / leads, source: "CALCULATED" };
}

/** Preferred conversion transport for new work (2026): Google Data Manager API. */
export const GOOGLE_CONVERSION_TRANSPORT = "GOOGLE_DATA_MANAGER_API" as const;

export const GOOGLE_CONVERSION_ELIGIBLE_EVENTS = [
  "LEAD_SUBMITTED",
  "APPLICATION_STARTED",
  "APPLICATION_SUBMITTED",
  "OFFER_ACCEPTED",
  "ENROLLED",
] as const;

export type GoogleConversionEligibleEvent = (typeof GOOGLE_CONVERSION_ELIGIBLE_EVENTS)[number];

export type GoogleConversionFeedbackConfig = {
  enabled: boolean;
  transport: typeof GOOGLE_CONVERSION_TRANSPORT;
  conversionActionId: string | null;
  allowedEvents: readonly GoogleConversionEligibleEvent[];
  requireConsent: boolean;
};

export const GOOGLE_CONVERSION_FEEDBACK_DEFAULT: GoogleConversionFeedbackConfig = {
  enabled: false,
  transport: GOOGLE_CONVERSION_TRANSPORT,
  conversionActionId: null,
  allowedEvents: ["LEAD_SUBMITTED", "APPLICATION_SUBMITTED", "ENROLLED"],
  requireConsent: true,
};

export function parseGoogleConversionFeedbackConfig(raw: unknown): GoogleConversionFeedbackConfig {
  const cfg = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const allowed = Array.isArray(cfg.google_conversion_allowed_events)
    ? cfg.google_conversion_allowed_events.filter(
        (e): e is GoogleConversionEligibleEvent =>
          typeof e === "string" &&
          (GOOGLE_CONVERSION_ELIGIBLE_EVENTS as readonly string[]).includes(e),
      )
    : [...GOOGLE_CONVERSION_FEEDBACK_DEFAULT.allowedEvents];
  return {
    enabled: cfg.google_conversion_feedback_enabled === true,
    transport: GOOGLE_CONVERSION_TRANSPORT,
    conversionActionId:
      typeof cfg.google_conversion_action_id === "string" && cfg.google_conversion_action_id.trim()
        ? cfg.google_conversion_action_id.trim()
        : null,
    allowedEvents: allowed.length > 0 ? allowed : GOOGLE_CONVERSION_FEEDBACK_DEFAULT.allowedEvents,
    requireConsent: cfg.google_conversion_require_consent !== false,
  };
}

export function buildGoogleConversionEventId(input: {
  institutionId: string;
  eventName: GoogleConversionEligibleEvent;
  externalLeadId: string;
  occurrence?: string | null;
}): string {
  const occurrence = (input.occurrence ?? "1").trim() || "1";
  return `issm:gads:${input.institutionId}:${input.eventName}:${input.externalLeadId}:${occurrence}`;
}

export type GoogleConversionEnqueueDecision =
  | { ok: true; eventId: string; transport: typeof GOOGLE_CONVERSION_TRANSPORT }
  | {
      ok: false;
      reason:
        | "CONVERSION_DISABLED"
        | "CONVERSION_ACTION_MISSING"
        | "CONVERSION_EVENT_NOT_ALLOWED"
        | "CONVERSION_CONSENT_REQUIRED"
        | "CONVERSION_EXTERNAL_ID_MISSING"
        | "CONVERSION_CLICK_ID_MISSING";
    };

/**
 * Gatekeeper for offline / enhanced conversion upload via Data Manager API.
 * Requires a click identifier (gclid/gbraid/wbraid) when enqueue is allowed.
 * Never performs network I/O or hashing of PII here.
 */
export function decideGoogleConversionEnqueue(input: {
  config: GoogleConversionFeedbackConfig;
  eventName: GoogleConversionEligibleEvent;
  institutionId: string;
  externalLeadId: string | null | undefined;
  consentGranted: boolean;
  gclId?: string | null;
  gbraid?: string | null;
  wbraid?: string | null;
  occurrence?: string | null;
}): GoogleConversionEnqueueDecision {
  if (!input.config.enabled) return { ok: false, reason: "CONVERSION_DISABLED" };
  if (!input.config.conversionActionId) return { ok: false, reason: "CONVERSION_ACTION_MISSING" };
  if (!input.config.allowedEvents.includes(input.eventName)) {
    return { ok: false, reason: "CONVERSION_EVENT_NOT_ALLOWED" };
  }
  if (input.config.requireConsent && !input.consentGranted) {
    return { ok: false, reason: "CONVERSION_CONSENT_REQUIRED" };
  }
  const externalLeadId = input.externalLeadId?.trim() || "";
  if (!externalLeadId) return { ok: false, reason: "CONVERSION_EXTERNAL_ID_MISSING" };
  const hasClick =
    Boolean(input.gclId?.trim()) || Boolean(input.gbraid?.trim()) || Boolean(input.wbraid?.trim());
  if (!hasClick) return { ok: false, reason: "CONVERSION_CLICK_ID_MISSING" };
  return {
    ok: true,
    transport: GOOGLE_CONVERSION_TRANSPORT,
    eventId: buildGoogleConversionEventId({
      institutionId: input.institutionId,
      eventName: input.eventName,
      externalLeadId,
      occurrence: input.occurrence,
    }),
  };
}
