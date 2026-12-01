/**
 * Shiksha lead-portal adapter.
 *
 * Public partner API: processShikshaLeadApi (PROPOSED contract).
 * Hub mock fixture: processShikshaMockFixture (QA/local Test Lead).
 * Legacy webhook stub: processShikshaWebhook remains 501 (unused by public route).
 *
 * Reuses processAdmissionLeadIntake for create / duplicate / assignment / CRM timeline.
 * Dedicated API keys — never reuse Collegedunia or other partner secrets.
 */

import "server-only";

import {
  DEFAULT_SHIKSHA_LEAD_MAPPINGS,
  DEFAULT_SHIKSHA_MAPPINGS,
  SHIKSHA_DEFAULT_SOURCE,
  SHIKSHA_LEAD_CONTRACT_VERSION,
  SHIKSHA_PROVIDER,
  extractShikshaExternalLeadId,
  normalizeShikshaFixturePayload,
  normalizeShikshaLeadPayload,
  sanitizeShikshaLeadPayload,
  shikshaReceiptRef,
  type ShikshaNormalizedLead,
} from "@/lib/admissions/shiksha-normalize";
import { buildVendorMachineAcknowledgement } from "@/lib/admissions/vendor-acknowledgement";
import { shikshaLeadRateBucketKey } from "@/lib/admissions/rate-limit-helpers";
import {
  loadFieldMappingsForIntake,
  loadIntegrationForWebhook,
  loadIntegrationSecrets,
  loadProgrammeMappingsForIntake,
  safeTimingEqual,
} from "@/server/services/admissions/integrations";
import { processAdmissionLeadIntake } from "@/server/services/admissions/lead-intake";
import { consumeAdmissionApiRateLimit } from "@/server/services/admissions/rate-limit";
import type { AdmissionLeadIntakeResult } from "@/types/admissions";
import type { VendorReceiptPublicStatus } from "@/lib/admissions/integration-hub-catalog";

const MAX_BODY_BYTES = 32 * 1024;

export const SHIKSHA_LEAD_API_MAX_BYTES = MAX_BODY_BYTES;

/** @deprecated Prefer public API readiness via Hub; kept for existing tests. */
export const SHIKSHA_LIVE_CONNECTION_STATUS = "PROPOSED_CONTRACT_PENDING_CONFIRMATION" as const;

export type ShikshaAdapterMode = "MOCK_FIXTURE" | "LIVE_BLOCKED" | "PUBLIC_API";

export type ShikshaLeadApiResponse = {
  ok: boolean;
  result?: AdmissionLeadIntakeResult["result"] | "RECEIVED";
  leadId?: string | null;
  reason?: string | null;
  status: number;
  contract_version?: string;
  success?: boolean;
  receipt_id?: string;
  ack_status?: VendorReceiptPublicStatus;
  message?: string;
};

export type ShikshaProcessResult = {
  ok: boolean;
  status: number;
  mode: ShikshaAdapterMode;
  body: {
    success: boolean;
    receipt_id?: string;
    status?: string;
    message: string;
    result?: AdmissionLeadIntakeResult["result"];
    reason?: string | null;
  };
  intake?: AdmissionLeadIntakeResult;
};

function withVendorAck(
  base: ShikshaLeadApiResponse,
  result: Pick<AdmissionLeadIntakeResult, "result" | "receiptCode" | "intakeEventId">,
): ShikshaLeadApiResponse {
  const ack = buildVendorMachineAcknowledgement({
    receiptCode: result.receiptCode,
    intakeEventId: result.intakeEventId,
    result: result.result,
  });
  return {
    ...base,
    contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
    success: ack.success,
    receipt_id: ack.receipt_id,
    ack_status: ack.status,
    message: ack.message,
  };
}

/**
 * Public Shiksha partner lead API.
 * Authenticated via per-institution Shiksha API key (never service-role / other partners).
 * Institution scope is the path parameter + matching API key — body cannot override it.
 * Source is always SHIKSHA (server-side).
 */
export async function processShikshaLeadApi(input: {
  institutionId: string;
  integrationId?: string | null;
  apiKey: string | null;
  clientIp: string | null;
  contentLength: number | null;
  idempotencyKey: string | null;
  payload: Record<string, unknown>;
}): Promise<ShikshaLeadApiResponse> {
  if (input.contentLength !== null && input.contentLength > MAX_BODY_BYTES) {
    return {
      ok: false,
      reason: "PAYLOAD_TOO_LARGE",
      status: 413,
      contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
    };
  }

  const allowed = await consumeAdmissionApiRateLimit({
    bucketKey: shikshaLeadRateBucketKey(input.institutionId, input.clientIp),
  });
  if (!allowed) {
    return {
      ok: false,
      reason: "RATE_LIMITED",
      status: 429,
      contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
    };
  }

  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: SHIKSHA_PROVIDER,
    integrationId: input.integrationId,
  });
  if (!integration) {
    return {
      ok: false,
      reason: "NOT_FOUND",
      status: 404,
      contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
    };
  }

  const secrets = await loadIntegrationSecrets(input.institutionId, integration.id);
  const expected = secrets.api_key ?? secrets.API_KEY ?? "";
  if (!expected || !input.apiKey || !safeTimingEqual(input.apiKey, expected)) {
    try {
      const { notifyVendorAuthFailureThreshold } = await import(
        "@/server/services/admissions/vendor-operational-alerts"
      );
      await notifyVendorAuthFailureThreshold({
        institutionId: input.institutionId,
        integrationId: integration.id,
      });
    } catch {
      /* best-effort; never leak secrets */
    }
    return {
      ok: false,
      reason: "UNAUTHORIZED",
      status: 401,
      contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
    };
  }

  // Capture partner unique id before privileged strip (lead_id may be their id).
  const preExternalId = extractShikshaExternalLeadId(input.payload);
  const payload = sanitizeShikshaLeadPayload(input.payload);

  const mappingsConfigured = await loadFieldMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const mappings =
    mappingsConfigured.length > 0
      ? mappingsConfigured
      : [...DEFAULT_SHIKSHA_LEAD_MAPPINGS];

  const programmeMaps = await loadProgrammeMappingsForIntake(
    input.institutionId,
    integration.id,
  );

  const { normalized, error } = normalizeShikshaLeadPayload(
    payload,
    mappings,
    programmeMaps,
    { preExtractedExternalLeadId: preExternalId },
  );
  if (!normalized) {
    return {
      ok: false,
      result: "INVALID",
      reason: error ?? "INVALID",
      status: 400,
      contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
    };
  }

  if (normalized.consentState === "denied") {
    return {
      ok: false,
      result: "INVALID",
      reason: "CONSENT_REQUIRED",
      status: 400,
      contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
    };
  }

  const externalLeadId =
    normalized.externalLeadId || input.idempotencyKey?.trim() || null;
  if (!externalLeadId) {
    return {
      ok: false,
      result: "INVALID",
      reason: "MISSING_EXTERNAL_LEAD_ID",
      status: 400,
      contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
    };
  }

  // Partner-stable idempotency — do not mint a new id on retries.
  const idempotencyKey = `shiksha:${externalLeadId}`;

  const result = await processAdmissionLeadIntake({
    institutionId: input.institutionId,
    provider: SHIKSHA_PROVIDER,
    integrationId: integration.id,
    idempotencyKey,
    externalLeadId,
    formOrCampaign: normalized.utmCampaign,
    source: SHIKSHA_DEFAULT_SOURCE,
    firstName: normalized.firstName,
    lastName: normalized.lastName,
    middleName: normalized.middleName,
    mobile: normalized.mobile,
    email: normalized.email,
    programmeCode: normalized.programmeCode,
    enquirySummary: normalized.enquirySummary,
    receivedAt: normalized.receivedAt ?? new Date().toISOString(),
    receiptRef: shikshaReceiptRef(normalized),
    metadata: {
      contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
      consent_state: normalized.consentState,
      city: normalized.city,
      state: normalized.state,
      course: normalized.courseRaw,
      faculty: normalized.faculty,
      specialisation: normalized.specialisation,
      utm_medium: normalized.utmMedium,
      utm_campaign: normalized.utmCampaign,
    },
  });

  if (result.result === "CREATED") {
    return withVendorAck(
      { ok: true, result: "CREATED", leadId: result.leadId, status: 201 },
      result,
    );
  }
  if (result.result === "DUPLICATE") {
    return withVendorAck(
      { ok: true, result: "DUPLICATE", reason: "DUPLICATE", status: 200 },
      result,
    );
  }
  if (result.result === "AMBIGUOUS_DUPLICATE") {
    return withVendorAck(
      { ok: true, result: "AMBIGUOUS_DUPLICATE", reason: "NEEDS_REVIEW", status: 200 },
      result,
    );
  }
  if (result.result === "INVALID") {
    return withVendorAck(
      { ok: false, result: "INVALID", reason: result.reason, status: 400 },
      result,
    );
  }
  if (!result.intakeEventId) {
    return withVendorAck(
      { ok: false, result: "FAILED", reason: "TEMPORARILY_UNAVAILABLE", status: 503 },
      { ...result, result: "FAILED" },
    );
  }
  return withVendorAck(
    { ok: true, result: "RECEIVED", reason: "QUEUED", status: 202 },
    { ...result, result: result.result === "RECEIVED" ? "RECEIVED" : "PROCESSING" },
  );
}

export async function processShikshaNormalizedLead(input: {
  institutionId: string;
  integrationId: string;
  lead: ShikshaNormalizedLead;
  mode?: ShikshaAdapterMode;
  batchId?: string | null;
}): Promise<ShikshaProcessResult> {
  const mode = input.mode ?? "MOCK_FIXTURE";
  const idempotencyKey = `shiksha:${input.integrationId}:${input.lead.externalLeadId}`;

  const result = await processAdmissionLeadIntake({
    institutionId: input.institutionId,
    provider: "SHIKSHA",
    integrationId: input.integrationId,
    idempotencyKey,
    externalLeadId: input.lead.externalLeadId,
    formOrCampaign: input.lead.campaign ?? input.lead.utmCampaign,
    batchId: input.batchId ?? null,
    source: SHIKSHA_DEFAULT_SOURCE,
    firstName: input.lead.firstName,
    lastName: input.lead.lastName,
    middleName: input.lead.middleName,
    mobile: input.lead.mobile,
    email: input.lead.email,
    programmeCode: input.lead.programmeCode,
    offeringCode: input.lead.offeringCode,
    enquirySummary: input.lead.enquirySummary,
    receivedAt: input.lead.receivedAt ?? new Date().toISOString(),
    metadata: {
      city: input.lead.city ?? null,
      state: input.lead.state ?? null,
      faculty: input.lead.faculty ?? null,
      specialisation: input.lead.specialisation ?? null,
      adapter_mode: mode,
    },
    receiptRef: {
      external_lead_id: input.lead.externalLeadId,
      campaign: input.lead.campaign ?? input.lead.utmCampaign ?? null,
      provider: SHIKSHA_PROVIDER,
    },
  });

  const ack = buildVendorMachineAcknowledgement({
    receiptCode: result.receiptCode,
    intakeEventId: result.intakeEventId,
    result: result.result,
    receivedAt: input.lead.receivedAt,
  });

  const ok =
    result.result === "CREATED" ||
    result.result === "DUPLICATE" ||
    result.result === "AMBIGUOUS_DUPLICATE" ||
    result.result === "RECEIVED" ||
    result.result === "PROCESSING";

  return {
    ok,
    status: result.result === "CREATED" ? 201 : result.result === "INVALID" ? 400 : 200,
    mode,
    body: {
      success: ack.success,
      receipt_id: ack.receipt_id,
      status: ack.status,
      message: ack.message,
      result: result.result,
      reason: result.result === "INVALID" ? result.reason : null,
    },
    intake: result,
  };
}

/** Legacy webhook entry — not the public partner route. Kept as 501. */
export async function processShikshaWebhook(_input: {
  institutionId: string;
  integrationId?: string | null;
  headers: Record<string, string | null>;
  payload: Record<string, unknown>;
}): Promise<ShikshaProcessResult> {
  return {
    ok: false,
    status: 501,
    mode: "LIVE_BLOCKED",
    body: {
      success: false,
      message:
        "Use POST /api/public/admissions/partners/shiksha/{institutionId} for the proposed partner API. Legacy webhook intake is not enabled.",
      reason: SHIKSHA_LIVE_CONNECTION_STATUS,
    },
  };
}

export async function processShikshaMockFixture(input: {
  institutionId: string;
  integrationId: string;
  apiKey: string | null;
  payload: Record<string, unknown>;
  batchId?: string | null;
}): Promise<ShikshaProcessResult> {
  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: "SHIKSHA",
    integrationId: input.integrationId,
  });
  if (!integration) {
    return {
      ok: false,
      status: 404,
      mode: "MOCK_FIXTURE",
      body: { success: false, message: "Shiksha connection not found.", reason: "NOT_FOUND" },
    };
  }
  if (!integration.enabled) {
    return {
      ok: false,
      status: 403,
      mode: "MOCK_FIXTURE",
      body: {
        success: false,
        message: "Shiksha connection is not enabled.",
        reason: "DISABLED",
      },
    };
  }

  const secrets = await loadIntegrationSecrets(input.institutionId, integration.id);
  const expected = secrets.api_key ?? secrets.webhook_key ?? secrets.API_KEY ?? "";
  if (expected) {
    if (!input.apiKey || !safeTimingEqual(input.apiKey, expected)) {
      try {
        const { notifyVendorAuthFailureThreshold } = await import(
          "@/server/services/admissions/vendor-operational-alerts"
        );
        await notifyVendorAuthFailureThreshold({
          institutionId: input.institutionId,
          integrationId: integration.id,
        });
      } catch {
        /* best-effort */
      }
      return {
        ok: false,
        status: 401,
        mode: "MOCK_FIXTURE",
        body: { success: false, message: "Unauthorized.", reason: "UNAUTHORIZED" },
      };
    }
  }

  const configured = await loadFieldMappingsForIntake(input.institutionId, integration.id);
  const mappings = configured.length > 0 ? configured : [...DEFAULT_SHIKSHA_MAPPINGS];
  const programmeMaps = await loadProgrammeMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const preExternalId = extractShikshaExternalLeadId(input.payload);
  const { normalized, error } = normalizeShikshaLeadPayload(
    sanitizeShikshaLeadPayload(input.payload),
    mappings,
    programmeMaps,
    { preExtractedExternalLeadId: preExternalId },
  );
  if (!normalized) {
    return {
      ok: false,
      status: 400,
      mode: "MOCK_FIXTURE",
      body: {
        success: false,
        message: "Submission could not be processed because required information is invalid.",
        reason: error ?? "INVALID",
        status: "REJECTED_INVALID",
      },
    };
  }

  return processShikshaNormalizedLead({
    institutionId: input.institutionId,
    integrationId: integration.id,
    batchId: input.batchId ?? null,
    mode: "MOCK_FIXTURE",
    lead: normalized,
  });
}

export {
  DEFAULT_SHIKSHA_LEAD_MAPPINGS,
  DEFAULT_SHIKSHA_MAPPINGS,
  SHIKSHA_DEFAULT_SOURCE,
  SHIKSHA_LEAD_CONTRACT_VERSION,
  SHIKSHA_PROVIDER,
  normalizeShikshaFixturePayload,
  normalizeShikshaLeadPayload,
  sanitizeShikshaLeadPayload,
  type ShikshaNormalizedLead,
};
