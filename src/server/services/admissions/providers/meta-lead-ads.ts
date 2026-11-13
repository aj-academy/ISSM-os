import "server-only";

import {
  verifyMetaSignature,
  verifyMetaWebhookChallenge,
} from "@/lib/admissions/integration-crypto";
import {
  ADMISSION_INTAKE_PROVIDER_TIMEOUT_MS,
  classifyProviderNetworkFailure,
} from "@/lib/admissions/intake-policy";
import { applyFieldMappings } from "@/lib/admissions/lead-intake-helpers";
import {
  DEFAULT_META_FIELD_MAPPINGS,
  META_GRAPH_LEAD_FIELDS,
  buildMetaWebhookReceiptRef,
  classifyMetaGraphFailure,
  extractMetaGraphLeadAttribution,
  extractMetaLeadgenReferences,
  mergeMetaReceiptRef,
  metaAttributionMetadata,
  metaFieldDataToRecord,
  resolveMetaFormOrCampaign,
  resolveMetaGraphVersion,
} from "@/lib/admissions/meta-lead-payload";
import { logger } from "@/lib/logger/logger";
import {
  defaultSourceForProvider,
  loadFieldMappingsForIntake,
  loadIntegrationForWebhook,
  loadIntegrationSecrets,
} from "@/server/services/admissions/integrations";
import {
  getAdmissionIntakeEngine,
  getAdmissionIntakeReceipt,
} from "@/server/services/admissions/lead-intake";
import type { AdmissionLeadIntakeResult } from "@/types/admissions";

export { verifyMetaSignature, verifyMetaWebhookChallenge };

export type MetaWebhookOutcome =
  | { accepted: false; status: 401 | 404 | 400; error: string }
  | { accepted: true; persisted: false; error: string }
  | { accepted: true; persisted: true; received: number; results: AdmissionLeadIntakeResult[] };

/**
 * Meta Lead Ads webhook — zero-loss ordering:
 *   1. verify signature (unverified payloads never become receipts),
 *   2. persist one RECEIVED receipt per leadgen_id (idempotent),
 *   3. only then fetch Graph lead details and run the common intake.
 * The webhook is acknowledged once receipts are durable; a Graph failure
 * leaves a retryable receipt (never an empty/invalid lead).
 */
export async function processMetaLeadAdsWebhook(input: {
  institutionId: string;
  integrationId?: string | null;
  rawBody: string;
  signatureHeader: string | null;
}): Promise<MetaWebhookOutcome> {
  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: "META_LEAD_ADS",
    integrationId: input.integrationId,
  });
  if (!integration) {
    return { accepted: false, status: 404, error: "Integration not found or disabled." };
  }

  const secrets = await loadIntegrationSecrets(input.institutionId, integration.id);
  const appSecret = secrets.app_secret ?? secrets.APP_SECRET ?? "";
  if (!appSecret || !verifyMetaSignature(input.rawBody, input.signatureHeader, appSecret)) {
    return { accepted: false, status: 401, error: "Invalid signature." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input.rawBody);
  } catch {
    return { accepted: false, status: 400, error: "Malformed payload." };
  }

  const leadgens = extractMetaLeadgenReferences(parsed);
  if (leadgens.length === 0) return { accepted: true, persisted: true, received: 0, results: [] };

  const engine = getAdmissionIntakeEngine();
  const receiptIds: string[] = [];
  try {
    for (const item of leadgens) {
      const receiptRef = buildMetaWebhookReceiptRef(item);
      const { receipt } = await engine.recordReceipt({
        institutionId: input.institutionId,
        provider: "META_LEAD_ADS",
        integrationId: integration.id,
        idempotencyKey: `meta:${item.leadgenId}`,
        externalLeadId: item.leadgenId,
        formOrCampaign: resolveMetaFormOrCampaign({
          campaignId: item.campaignId,
          formId: item.formId,
        }),
        receivedAt: item.createdTime
          ? new Date(item.createdTime * 1000).toISOString()
          : new Date().toISOString(),
        receiptRef,
        isTest: false,
      });
      receiptIds.push(receipt.id);
    }
  } catch (error) {
    logger.error("Meta intake receipt persistence failed", {
      message: error instanceof Error ? error.message.slice(0, 120) : "unknown",
    });
    // Not acknowledged: Meta retries delivery, already-stored receipts dedupe.
    return { accepted: true, persisted: false, error: "RECEIPT_PERSIST_FAILED" };
  }

  const results: AdmissionLeadIntakeResult[] = [];
  for (const eventId of receiptIds) {
    results.push(
      await processMetaLeadReceipt({ institutionId: input.institutionId, eventId, manual: false }),
    );
  }
  return { accepted: true, persisted: true, received: receiptIds.length, results };
}

export type MetaGraphFetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * Idempotent processor for one Meta receipt. Safe to call from the webhook,
 * operator retry, or the retry worker: it claims the receipt first, so
 * concurrent callers cannot both fetch/create, and a CREATED receipt replays.
 */
export async function processMetaLeadReceipt(
  input: { institutionId: string; eventId: string; manual: boolean },
  deps: { fetchImpl?: MetaGraphFetch; timeoutMs?: number } = {},
): Promise<AdmissionLeadIntakeResult> {
  const engine = getAdmissionIntakeEngine();
  const receipt = await getAdmissionIntakeReceipt(input.institutionId, input.eventId);
  if (!receipt) {
    return {
      result: "FAILED",
      leadId: null,
      existingLeadId: null,
      reason: "RETRY_EVENT_NOT_FOUND",
      errorCategory: "INTERNAL_ERROR",
      source: null,
      externalLeadId: null,
      intakeEventId: null,
      assignmentMode: null,
      assignedToUserId: null,
    };
  }

  const claimed = await engine.claim(receipt, { manual: input.manual });
  if (!claimed) return engine.resolveUnclaimed(receipt, { manual: input.manual });

  const leadgenId =
    (typeof claimed.receipt_ref?.leadgen_id === "string" && claimed.receipt_ref.leadgen_id) ||
    claimed.external_lead_id;
  if (!leadgenId || !claimed.integration_id) {
    return engine.failClaimed(claimed, {
      result: "PERMANENT_FAILURE",
      category: "PERMANENT_FAILURE",
      reason: "META_RECEIPT_MISSING_REFERENCE",
    });
  }

  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: "META_LEAD_ADS",
    integrationId: claimed.integration_id,
  });
  if (!integration) {
    return engine.failClaimed(claimed, {
      result: "AUTH_ERROR",
      category: "AUTH_ERROR",
      reason: "META_INTEGRATION_DISABLED",
    });
  }
  const secrets = await loadIntegrationSecrets(input.institutionId, integration.id);
  const pageToken = secrets.page_access_token ?? secrets.PAGE_ACCESS_TOKEN ?? "";
  if (!pageToken) {
    return engine.failClaimed(claimed, {
      result: "AUTH_ERROR",
      category: "AUTH_ERROR",
      reason: "META_PAGE_TOKEN_NOT_CONFIGURED",
    });
  }

  const version = resolveMetaGraphVersion(
    (integration.config as Record<string, unknown> | null)?.graph_api_version,
  );
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(leadgenId)}?fields=${META_GRAPH_LEAD_FIELDS}`;
  const fetchImpl: MetaGraphFetch = deps.fetchImpl ?? ((u, init) => fetch(u, { method: "GET", ...init }));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? ADMISSION_INTAKE_PROVIDER_TIMEOUT_MS);

  let body: unknown;
  try {
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${pageToken}` },
      signal: controller.signal,
    });
    body = await response.json().catch(() => null);
    if (!response.ok) {
      const failure = classifyMetaGraphFailure(response.status, body);
      logger.warn("Meta lead fetch failed", { status: response.status, result: failure.result });
      return engine.failClaimed(claimed, failure);
    }
  } catch (error) {
    return engine.failClaimed(claimed, classifyProviderNetworkFailure(error));
  } finally {
    clearTimeout(timer);
  }

  const graphAttribution = extractMetaGraphLeadAttribution(body, leadgenId);
  const pageId =
    typeof claimed.receipt_ref?.page_id === "string" ? claimed.receipt_ref.page_id : null;
  const enrichedRef = mergeMetaReceiptRef(claimed.receipt_ref, graphAttribution, pageId);
  const formOrCampaign = resolveMetaFormOrCampaign({
    campaignId: graphAttribution.campaignId,
    formId: graphAttribution.formId,
    existing: claimed.form_or_campaign,
  });

  try {
    await engine.enrichClaimedAttribution(claimed, {
      receiptRef: enrichedRef,
      formOrCampaign,
    });
  } catch (error) {
    logger.warn("Meta receipt attribution enrich skipped", {
      message: error instanceof Error ? error.message.slice(0, 80) : "unknown",
    });
  }

  const rawFields = metaFieldDataToRecord(
    (body as { field_data?: unknown } | null)?.field_data,
  );
  if (!rawFields) {
    return engine.failClaimed(claimed, {
      result: "PROVIDER_ERROR",
      category: "PROVIDER_ERROR",
      reason: "META_MALFORMED_LEAD_RESPONSE",
    });
  }

  const configured = await loadFieldMappingsForIntake(input.institutionId, integration.id);
  const mapped = applyFieldMappings(
    rawFields,
    configured.length > 0 ? configured : DEFAULT_META_FIELD_MAPPINGS,
  );
  return engine.runClaimed(claimed, {
    institutionId: input.institutionId,
    provider: "META_LEAD_ADS",
    integrationId: integration.id,
    idempotencyKey: claimed.idempotency_key,
    externalLeadId: leadgenId,
    formOrCampaign,
    // Stable primary source: always the provider, never a free-text field.
    source: defaultSourceForProvider("META_LEAD_ADS"),
    firstName: mapped.firstName ?? "",
    lastName: mapped.lastName ?? "",
    middleName: mapped.middleName,
    mobile: mapped.mobile ?? "",
    email: mapped.email,
    programmeCode: mapped.programmeCode,
    offeringCode: mapped.offeringCode,
    enquirySummary: mapped.enquirySummary,
    receivedAt: claimed.received_at,
    metadata: metaAttributionMetadata(enrichedRef),
    receiptRef: enrichedRef,
  });
}
