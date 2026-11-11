import "server-only";

import {
  buildGoogleAdsReceiptRef,
  googleAdsAttributionMetadata,
  parseGoogleAdsLeadPayload,
  resolveGoogleAdsFormOrCampaign,
} from "@/lib/admissions/google-ads-payload";
import {
  defaultSourceForProvider,
  loadFieldMappingsForIntake,
  loadIntegrationForWebhook,
  loadIntegrationSecrets,
  safeTimingEqual,
} from "@/server/services/admissions/integrations";
import { processAdmissionLeadIntake } from "@/server/services/admissions/lead-intake";
import type { AdmissionLeadIntakeResult } from "@/types/admissions";

export type GoogleAdsWebhookOutcome =
  | { accepted: false; status: 400 | 401 | 404; error: string }
  | { accepted: true; persisted: boolean; result: AdmissionLeadIntakeResult };

function parseSubmitTime(value: string | null) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

/**
 * Google Ads Lead Form webhook processor.
 *
 * Authentication: Google sends the configured webhook key in the JSON body
 * as `google_key`; it is compared in constant time with the stored
 * `webhook_key` secret. The legacy `X-ISSM-Webhook-Key` / Bearer header is
 * still accepted for custom relays. `google_key` is never an identifier and
 * is never persisted.
 *
 * Identity: `lead_id` is the external lead id (idempotency key
 * `google_ads:<lead_id>`). `is_test: true` submissions (Google's "Send test
 * data") are recorded as TEST_EVENT receipts under `google_ads:test:<lead_id>`
 * and never create a lead.
 */
export async function processGoogleAdsLeadForm(input: {
  institutionId: string;
  integrationId?: string | null;
  authHeader: string | null;
  webhookKeyHeader: string | null;
  payload: Record<string, unknown>;
}): Promise<GoogleAdsWebhookOutcome> {
  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: "GOOGLE_ADS_LEAD_FORMS",
    integrationId: input.integrationId,
  });
  if (!integration) {
    return { accepted: false, status: 404, error: "Integration not found or disabled." };
  }

  const secrets = await loadIntegrationSecrets(input.institutionId, integration.id);
  const expectedKey = secrets.webhook_key ?? secrets.WEBHOOK_KEY ?? "";
  if (!expectedKey) {
    return { accepted: false, status: 401, error: "Invalid authentication." };
  }

  const bodyKey = typeof input.payload.google_key === "string" ? input.payload.google_key.trim() : "";
  const headerKey =
    input.webhookKeyHeader?.trim() ||
    (input.authHeader?.toLowerCase().startsWith("bearer ") ? input.authHeader.slice(7).trim() : "");
  const provided = bodyKey || headerKey;
  if (!provided || !safeTimingEqual(provided, expectedKey)) {
    return { accepted: false, status: 401, error: "Invalid authentication." };
  }

  const configured = await loadFieldMappingsForIntake(input.institutionId, integration.id);
  const parsed = parseGoogleAdsLeadPayload(input.payload, configured);
  if (!parsed.ok) {
    return { accepted: false, status: 400, error: parsed.reason };
  }

  const receiptRef = buildGoogleAdsReceiptRef(parsed);
  const formOrCampaign = resolveGoogleAdsFormOrCampaign({
    campaignId: parsed.campaignId,
    formId: parsed.formId,
    mapped: parsed.mapped.formOrCampaign,
  });
  const result = await processAdmissionLeadIntake({
    institutionId: input.institutionId,
    provider: "GOOGLE_ADS_LEAD_FORMS",
    integrationId: integration.id,
    idempotencyKey: parsed.isTest ? `google_ads:test:${parsed.leadId}` : `google_ads:${parsed.leadId}`,
    externalLeadId: parsed.leadId,
    formOrCampaign,
    // Stable primary source: the provider, not a free-text column.
    source: defaultSourceForProvider("GOOGLE_ADS_LEAD_FORMS"),
    firstName: parsed.mapped.firstName ?? "",
    lastName: parsed.mapped.lastName ?? "",
    middleName: parsed.mapped.middleName,
    mobile: parsed.mapped.mobile ?? "",
    email: parsed.mapped.email,
    programmeCode: parsed.mapped.programmeCode,
    offeringCode: parsed.mapped.offeringCode,
    enquirySummary: parsed.mapped.enquirySummary,
    receivedAt: parseSubmitTime(parsed.submittedAt) ?? new Date().toISOString(),
    isTest: parsed.isTest,
    receiptRef,
    metadata: googleAdsAttributionMetadata(receiptRef),
  });

  return {
    accepted: true,
    persisted: result.reason !== "RECEIPT_PERSIST_FAILED",
    result,
  };
}
