import "server-only";

import { logger } from "@/lib/logger/logger";
import {
  verifyMetaSignature,
  verifyMetaWebhookChallenge,
} from "@/lib/admissions/integration-crypto";
import {
  defaultSourceForProvider,
  loadFieldMappingsForIntake,
  loadIntegrationForWebhook,
  loadIntegrationSecrets,
} from "@/server/services/admissions/integrations";
import {
  applyFieldMappings,
  processAdmissionLeadIntake,
} from "@/server/services/admissions/lead-intake";
import type { AdmissionLeadIntakeResult } from "@/types/admissions";

export { verifyMetaSignature, verifyMetaWebhookChallenge };

const META_GRAPH = "https://graph.facebook.com/v21.0";

type MetaLeadgenChange = {
  field?: string;
  value?: {
    leadgen_id?: string;
    page_id?: string;
    form_id?: string;
    created_time?: number;
  };
};

function extractLeadgenIds(payload: unknown): Array<{
  leadgenId: string;
  pageId: string | null;
  formId: string | null;
  createdTime: number | null;
}> {
  const out: Array<{
    leadgenId: string;
    pageId: string | null;
    formId: string | null;
    createdTime: number | null;
  }> = [];
  if (!payload || typeof payload !== "object") return out;
  const entries = (payload as { entry?: Array<{ changes?: MetaLeadgenChange[] }> }).entry ?? [];
  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "leadgen" || !change.value?.leadgen_id) continue;
      out.push({
        leadgenId: String(change.value.leadgen_id),
        pageId: change.value.page_id ? String(change.value.page_id) : null,
        formId: change.value.form_id ? String(change.value.form_id) : null,
        createdTime: change.value.created_time ?? null,
      });
    }
  }
  return out;
}

function fieldDataToRecord(
  fieldData: Array<{ name?: string; values?: string[] }> | undefined,
): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  for (const field of fieldData ?? []) {
    if (!field.name) continue;
    raw[field.name] = (field.values ?? [])[0] ?? "";
  }
  return raw;
}

const DEFAULT_META_MAPPINGS = [
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "phone_number", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
];

/**
 * Process a verified Meta Lead Ads webhook payload for one institution.
 * Fetches lead details from Graph API when a page access token is configured.
 */
export async function processMetaLeadAdsWebhook(input: {
  institutionId: string;
  integrationId?: string | null;
  rawBody: string;
  signatureHeader: string | null;
}): Promise<{ accepted: boolean; results: AdmissionLeadIntakeResult[]; error?: string }> {
  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: "META_LEAD_ADS",
    integrationId: input.integrationId,
  });
  if (!integration) {
    return { accepted: false, results: [], error: "Integration not found or disabled." };
  }

  const secrets = await loadIntegrationSecrets(input.institutionId, integration.id);
  const appSecret = secrets.app_secret ?? secrets.APP_SECRET ?? "";
  if (!appSecret || !verifyMetaSignature(input.rawBody, input.signatureHeader, appSecret)) {
    return { accepted: false, results: [], error: "Invalid signature." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input.rawBody);
  } catch {
    return { accepted: false, results: [], error: "Malformed payload." };
  }

  const leadgens = extractLeadgenIds(parsed);
  if (leadgens.length === 0) {
    return { accepted: true, results: [] };
  }

  const pageToken = secrets.page_access_token ?? secrets.PAGE_ACCESS_TOKEN ?? "";
  const mappingsConfigured = await loadFieldMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const mappings = mappingsConfigured.length > 0 ? mappingsConfigured : DEFAULT_META_MAPPINGS;

  const results: AdmissionLeadIntakeResult[] = [];
  for (const item of leadgens) {
    let rawFields: Record<string, unknown> = {};
    if (pageToken) {
      try {
        const url = `${META_GRAPH}/${encodeURIComponent(item.leadgenId)}?access_token=${encodeURIComponent(pageToken)}`;
        const response = await fetch(url, { method: "GET" });
        if (!response.ok) {
          logger.warn("Meta lead fetch failed", { status: response.status });
          results.push(
            await processAdmissionLeadIntake({
              institutionId: input.institutionId,
              provider: "META_LEAD_ADS",
              integrationId: integration.id,
              idempotencyKey: `meta:${item.leadgenId}`,
              externalLeadId: item.leadgenId,
              formOrCampaign: item.formId,
              source: defaultSourceForProvider("META_LEAD_ADS"),
              firstName: "",
              lastName: "",
              mobile: "",
              receivedAt: item.createdTime
                ? new Date(item.createdTime * 1000).toISOString()
                : undefined,
            }),
          );
          continue;
        }
        const body = (await response.json()) as {
          field_data?: Array<{ name?: string; values?: string[] }>;
        };
        rawFields = fieldDataToRecord(body.field_data);
      } catch (error) {
        logger.warn("Meta lead fetch error", {
          message: error instanceof Error ? error.message : "unknown",
        });
      }
    }

    const mapped = applyFieldMappings(rawFields, mappings);
    const result = await processAdmissionLeadIntake({
      institutionId: input.institutionId,
      provider: "META_LEAD_ADS",
      integrationId: integration.id,
      idempotencyKey: `meta:${item.leadgenId}`,
      externalLeadId: item.leadgenId,
      formOrCampaign: item.formId ?? mapped.formOrCampaign ?? null,
      source: (mapped.source as "META_LEAD_ADS") || defaultSourceForProvider("META_LEAD_ADS"),
      firstName: mapped.firstName ?? "",
      lastName: mapped.lastName ?? "",
      middleName: mapped.middleName,
      mobile: mapped.mobile ?? "",
      email: mapped.email,
      programmeCode: mapped.programmeCode,
      offeringCode: mapped.offeringCode,
      enquirySummary: mapped.enquirySummary,
      receivedAt: item.createdTime
        ? new Date(item.createdTime * 1000).toISOString()
        : undefined,
      metadata: {
        page_id: item.pageId,
        form_id: item.formId,
      },
    });
    results.push(result);
  }

  return { accepted: true, results };
}
