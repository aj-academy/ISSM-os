/**
 * Collegedunia lead-portal adapter.
 *
 * Reuses processAdmissionLeadIntake for create / duplicate / assignment / CRM timeline.
 * Partner field mapping lives in collegedunia-normalize.ts (PROPOSED contract).
 * Integration remains disabled by default until Admissions enables it in the Hub.
 */

import "server-only";

import {
  COLLEGEDUNIA_DEFAULT_SOURCE,
  COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
  COLLEGEDUNIA_PROVIDER,
  DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS,
  collegeduniaReceiptRef,
  normalizeCollegeduniaLeadPayload,
  sanitizeCollegeduniaLeadPayload,
} from "@/lib/admissions/collegedunia-normalize";
import { buildVendorMachineAcknowledgement } from "@/lib/admissions/vendor-acknowledgement";
import { collegeduniaLeadRateBucketKey } from "@/lib/admissions/rate-limit-helpers";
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

export const COLLEGEDUNIA_LEAD_API_MAX_BYTES = MAX_BODY_BYTES;

export type CollegeduniaLeadApiResponse = {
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

function withVendorAck(
  base: CollegeduniaLeadApiResponse,
  result: Pick<AdmissionLeadIntakeResult, "result" | "receiptCode" | "intakeEventId">,
): CollegeduniaLeadApiResponse {
  const ack = buildVendorMachineAcknowledgement({
    receiptCode: result.receiptCode,
    intakeEventId: result.intakeEventId,
    result: result.result,
  });
  return {
    ...base,
    contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
    success: ack.success,
    receipt_id: ack.receipt_id,
    ack_status: ack.status,
    message: ack.message,
  };
}

/**
 * Public Collegedunia partner lead API.
 * Authenticated via per-institution API key (never service-role credentials).
 * Institution scope is the path parameter + matching API key — body cannot override it.
 * Source is always COLLEGEDUNIA (server-side).
 */
export async function processCollegeduniaLeadApi(input: {
  institutionId: string;
  integrationId?: string | null;
  apiKey: string | null;
  clientIp: string | null;
  contentLength: number | null;
  idempotencyKey: string | null;
  payload: Record<string, unknown>;
}): Promise<CollegeduniaLeadApiResponse> {
  if (input.contentLength !== null && input.contentLength > MAX_BODY_BYTES) {
    return {
      ok: false,
      reason: "PAYLOAD_TOO_LARGE",
      status: 413,
      contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
    };
  }

  const allowed = await consumeAdmissionApiRateLimit({
    bucketKey: collegeduniaLeadRateBucketKey(input.institutionId, input.clientIp),
  });
  if (!allowed) {
    return {
      ok: false,
      reason: "RATE_LIMITED",
      status: 429,
      contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
    };
  }

  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: COLLEGEDUNIA_PROVIDER,
    integrationId: input.integrationId,
  });
  if (!integration) {
    return {
      ok: false,
      reason: "NOT_FOUND",
      status: 404,
      contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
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
      contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
    };
  }

  const payload = sanitizeCollegeduniaLeadPayload(input.payload);

  const mappingsConfigured = await loadFieldMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const mappings =
    mappingsConfigured.length > 0
      ? mappingsConfigured
      : [...DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS];

  const programmeMaps = await loadProgrammeMappingsForIntake(
    input.institutionId,
    integration.id,
  );

  const { normalized, error } = normalizeCollegeduniaLeadPayload(
    payload,
    mappings,
    programmeMaps,
  );
  if (!normalized) {
    return {
      ok: false,
      result: "INVALID",
      reason: error ?? "INVALID",
      status: 400,
      contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
    };
  }

  if (normalized.consentState === "denied") {
    return {
      ok: false,
      result: "INVALID",
      reason: "CONSENT_REQUIRED",
      status: 400,
      contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
    };
  }

  const externalLeadId =
    normalized.externalLeadId ||
    input.idempotencyKey?.trim() ||
    null;
  if (!externalLeadId) {
    return {
      ok: false,
      result: "INVALID",
      reason: "MISSING_EXTERNAL_LEAD_ID",
      status: 400,
      contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
    };
  }

  const idempotencyKey = `collegedunia:${externalLeadId}`;

  const result = await processAdmissionLeadIntake({
    institutionId: input.institutionId,
    provider: COLLEGEDUNIA_PROVIDER,
    integrationId: integration.id,
    idempotencyKey,
    externalLeadId,
    formOrCampaign: normalized.utmCampaign,
    source: COLLEGEDUNIA_DEFAULT_SOURCE,
    firstName: normalized.firstName,
    lastName: normalized.lastName,
    middleName: normalized.middleName,
    mobile: normalized.mobile,
    email: normalized.email,
    // Only mapped programme codes — unknown courses stay null (programme-neutral).
    programmeCode: normalized.programmeCode,
    enquirySummary: normalized.enquirySummary,
    receivedAt: normalized.receivedAt ?? new Date().toISOString(),
    receiptRef: collegeduniaReceiptRef(normalized),
    metadata: {
      contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
      consent_state: normalized.consentState,
      city: normalized.city,
      state: normalized.state,
      course: normalized.courseRaw,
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

export {
  COLLEGEDUNIA_DEFAULT_SOURCE,
  COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
  COLLEGEDUNIA_PROVIDER,
  DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS,
  normalizeCollegeduniaLeadPayload,
  sanitizeCollegeduniaLeadPayload,
};
