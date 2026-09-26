import "server-only";

import {
  defaultSourceForProvider,
  loadFieldMappingsForIntake,
  loadIntegrationForWebhook,
  loadIntegrationSecrets,
  safeTimingEqual,
} from "@/server/services/admissions/integrations";
import {
  applyFieldMappings,
  processAdmissionLeadIntake,
} from "@/server/services/admissions/lead-intake";
import type { AdmissionLeadIntakeResult } from "@/types/admissions";

const DEFAULT_GOOGLE_MAPPINGS = [
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "phone_number", issm_field: "mobile" },
  { external_field: "user_phone", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
  { external_field: "user_email", issm_field: "email" },
];

/**
 * Google Ads Lead Form webhook / inbound webhook processor.
 * Authenticates with a shared webhook key configured per institution.
 */
export async function processGoogleAdsLeadForm(input: {
  institutionId: string;
  integrationId?: string | null;
  authHeader: string | null;
  webhookKeyHeader: string | null;
  payload: Record<string, unknown>;
}): Promise<{ accepted: boolean; result?: AdmissionLeadIntakeResult; error?: string }> {
  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: "GOOGLE_ADS_LEAD_FORMS",
    integrationId: input.integrationId,
  });
  if (!integration) {
    return { accepted: false, error: "Integration not found or disabled." };
  }

  const secrets = await loadIntegrationSecrets(input.institutionId, integration.id);
  const expectedKey = secrets.webhook_key ?? secrets.WEBHOOK_KEY ?? "";
  if (!expectedKey) {
    return { accepted: false, error: "Webhook key is not configured." };
  }

  const provided =
    input.webhookKeyHeader?.trim() ||
    (input.authHeader?.toLowerCase().startsWith("bearer ")
      ? input.authHeader.slice(7).trim()
      : "");
  if (!provided || !safeTimingEqual(provided, expectedKey)) {
    return { accepted: false, error: "Invalid authentication." };
  }

  const externalLeadId = String(
    input.payload.lead_id ??
      input.payload.gcl_id ??
      input.payload.id ??
      input.payload.google_key ??
      "",
  ).trim();
  if (!externalLeadId) {
    return { accepted: false, error: "Missing external lead id." };
  }

  const mappingsConfigured = await loadFieldMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const mappings = mappingsConfigured.length > 0 ? mappingsConfigured : DEFAULT_GOOGLE_MAPPINGS;
  const mapped = applyFieldMappings(input.payload, mappings);

  const formOrCampaign = String(
    input.payload.campaign_id ??
      input.payload.form_id ??
      input.payload.campaign_name ??
      mapped.formOrCampaign ??
      "",
  ).trim() || null;

  const result = await processAdmissionLeadIntake({
    institutionId: input.institutionId,
    provider: "GOOGLE_ADS_LEAD_FORMS",
    integrationId: integration.id,
    idempotencyKey: `google_ads:${externalLeadId}`,
    externalLeadId,
    formOrCampaign,
    source:
      (mapped.source as "GOOGLE_ADS") || defaultSourceForProvider("GOOGLE_ADS_LEAD_FORMS"),
    firstName: mapped.firstName ?? "",
    lastName: mapped.lastName ?? "",
    middleName: mapped.middleName,
    mobile: mapped.mobile ?? "",
    email: mapped.email,
    programmeCode: mapped.programmeCode,
    offeringCode: mapped.offeringCode,
    enquirySummary: mapped.enquirySummary,
    receivedAt: new Date().toISOString(),
    metadata: {
      campaign_id: formOrCampaign,
    },
  });

  return { accepted: true, result };
}
