import "server-only";

import {
  buildCrmDerivedGoogleAdsCampaignRow,
  decideGoogleConversionEnqueue,
  isGoogleAdsApiRunnable,
  parseGoogleAdsConnectionConfig,
  parseGoogleAdsReportingConfig,
  parseGoogleConversionFeedbackConfig,
  type GoogleAdsCampaignReportRow,
  type GoogleConversionEligibleEvent,
} from "@/lib/admissions/google-ads-api";
import { logger } from "@/lib/logger/logger";

/**
 * Institution-scoped Google Ads API connection probe (no live network).
 * OAuth tokens remain in encrypted integration secrets; this only evaluates flags.
 */
export function describeGoogleAdsConnection(integrationConfig: unknown): {
  runnable: boolean;
  reason: string | null;
  customerId: string | null;
  loginCustomerId: string | null;
} {
  const config = parseGoogleAdsConnectionConfig(integrationConfig);
  if (!config.apiEnabled) {
    return { runnable: false, reason: "GOOGLE_ADS_API_DISABLED", customerId: config.customerId, loginCustomerId: config.loginCustomerId };
  }
  if (!config.oauthConfigured) {
    return {
      runnable: false,
      reason: "GOOGLE_ADS_OAUTH_NOT_CONFIGURED",
      customerId: config.customerId,
      loginCustomerId: config.loginCustomerId,
    };
  }
  if (!config.customerId) {
    return {
      runnable: false,
      reason: "GOOGLE_ADS_CUSTOMER_ID_MISSING",
      customerId: null,
      loginCustomerId: config.loginCustomerId,
    };
  }
  return {
    runnable: isGoogleAdsApiRunnable(config),
    reason: null,
    customerId: config.customerId,
    loginCustomerId: config.loginCustomerId,
  };
}

/**
 * Campaign reporting entrypoint. Live Google Ads API metrics are not fetched
 * until api + reporting flags and OAuth are approved. CRM-derived counts only.
 */
export async function listGoogleAdsCampaignReport(input: {
  institutionId: string;
  integrationConfig: unknown;
  dateStart: string;
  dateEnd: string;
  crmLeadCountsByCampaign: Record<string, number>;
}): Promise<
  | { ok: false; reason: string }
  | { ok: true; mode: "CRM_DERIVED_ONLY"; rows: GoogleAdsCampaignReportRow[] }
> {
  const reporting = parseGoogleAdsReportingConfig(input.integrationConfig);
  if (!reporting.enabled) {
    return { ok: false, reason: "GOOGLE_ADS_REPORTING_DISABLED" };
  }
  const connection = describeGoogleAdsConnection(input.integrationConfig);
  if (!connection.runnable) {
    return { ok: false, reason: connection.reason ?? "GOOGLE_ADS_API_NOT_RUNNABLE" };
  }

  const rows = Object.entries(input.crmLeadCountsByCampaign).map(([campaignId, leadCount]) =>
    buildCrmDerivedGoogleAdsCampaignRow({
      campaignId,
      dateStart: input.dateStart,
      dateEnd: input.dateEnd,
      leadCount,
    }),
  );
  return { ok: true, mode: "CRM_DERIVED_ONLY", rows };
}

/**
 * Opt-in conversion feedback via Google Data Manager API.
 * Does not call Google; reserves a deterministic event id for dedupe.
 */
export async function enqueueGoogleConversionFeedback(input: {
  institutionId: string;
  integrationConfig: unknown;
  eventName: GoogleConversionEligibleEvent;
  externalLeadId: string | null | undefined;
  consentGranted: boolean;
  gclId?: string | null;
  gbraid?: string | null;
  wbraid?: string | null;
  occurrence?: string | null;
}): Promise<{ queued: false; reason: string } | { queued: true; eventId: string; transport: string; note: string }> {
  const config = parseGoogleConversionFeedbackConfig(input.integrationConfig);
  const decision = decideGoogleConversionEnqueue({
    config,
    eventName: input.eventName,
    institutionId: input.institutionId,
    externalLeadId: input.externalLeadId,
    consentGranted: input.consentGranted,
    gclId: input.gclId,
    gbraid: input.gbraid,
    wbraid: input.wbraid,
    occurrence: input.occurrence,
  });
  if (!decision.ok) {
    return { queued: false, reason: decision.reason };
  }
  logger.info("Google conversion feedback gated (Data Manager transport not activated)", {
    institutionId: input.institutionId,
    eventName: input.eventName,
    eventId: decision.eventId,
  });
  return {
    queued: true,
    eventId: decision.eventId,
    transport: decision.transport,
    note: "Data Manager API transport disabled pending Google account eligibility and product approval; event id reserved for dedupe.",
  };
}
