import "server-only";

import { createHash } from "node:crypto";

import {
  applyFieldMappings,
  canonicalIntakeMobile,
  normalizeIntakeEmail,
} from "@/lib/admissions/lead-intake-helpers";
import { buildVendorMachineAcknowledgement } from "@/lib/admissions/vendor-acknowledgement";
import {
  DEFAULT_WEBSITE_LEAD_MAPPINGS,
  WEBSITE_LEAD_CONTRACT_VERSION,
  enrichWebsiteEnquirySummary,
  extractWebsiteLeadAttribution,
  optionalClientUuid,
  sanitizeWebsiteLeadPayload,
  websiteLeadFormOrCampaign,
} from "@/lib/admissions/website-lead-contract";
import {
  defaultSourceForProvider,
  loadFieldMappingsForIntake,
  loadIntegrationForWebhook,
  loadIntegrationSecrets,
  safeTimingEqual,
} from "@/server/services/admissions/integrations";
import { processAdmissionLeadIntake } from "@/server/services/admissions/lead-intake";
import {
  consumeAdmissionApiRateLimit,
  websiteLeadRateBucketKey,
} from "@/server/services/admissions/rate-limit";
import type { AdmissionLeadIntakeResult } from "@/types/admissions";
import type { VendorReceiptPublicStatus } from "@/lib/admissions/integration-hub-catalog";

const MAX_BODY_BYTES = 32 * 1024;

export type WebsiteLeadApiResponse = {
  ok: boolean;
  result?: AdmissionLeadIntakeResult["result"] | "RECEIVED";
  leadId?: string | null;
  reason?: string | null;
  status: number;
  contract_version?: string;
  /** Privacy-safe vendor acknowledgement fields (no counsellor / CRM ids). */
  success?: boolean;
  receipt_id?: string;
  ack_status?: VendorReceiptPublicStatus;
  message?: string;
};

function withVendorAck(
  base: WebsiteLeadApiResponse,
  result: Pick<AdmissionLeadIntakeResult, "result" | "receiptCode" | "intakeEventId">,
): WebsiteLeadApiResponse {
  const ack = buildVendorMachineAcknowledgement({
    receiptCode: result.receiptCode,
    intakeEventId: result.intakeEventId,
    result: result.result,
  });
  return {
    ...base,
    contract_version: WEBSITE_LEAD_CONTRACT_VERSION,
    success: ack.success,
    receipt_id: ack.receipt_id,
    ack_status: ack.status,
    message: ack.message,
  };
}

/**
 * Public website / enquiry form lead API.
 * Authenticated via per-institution API key (never service-role credentials).
 * Institution scope is the path parameter + matching API key — body cannot override it.
 */
export async function processWebsiteLeadApi(input: {
  institutionId: string;
  integrationId?: string | null;
  apiKey: string | null;
  clientIp: string | null;
  contentLength: number | null;
  idempotencyKey: string | null;
  payload: Record<string, unknown>;
}): Promise<WebsiteLeadApiResponse> {
  if (input.contentLength !== null && input.contentLength > MAX_BODY_BYTES) {
    return { ok: false, reason: "PAYLOAD_TOO_LARGE", status: 413 };
  }

  const allowed = await consumeAdmissionApiRateLimit({
    bucketKey: websiteLeadRateBucketKey(input.institutionId, input.clientIp),
  });
  if (!allowed) {
    return { ok: false, reason: "RATE_LIMITED", status: 429 };
  }

  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: "WEBSITE_API",
    integrationId: input.integrationId,
  });
  if (!integration) {
    return { ok: false, reason: "NOT_FOUND", status: 404 };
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
    return { ok: false, reason: "UNAUTHORIZED", status: 401 };
  }

  const payload = sanitizeWebsiteLeadPayload(input.payload);
  const attribution = extractWebsiteLeadAttribution(payload);
  if (attribution.consentState === "denied") {
    return {
      ok: false,
      result: "INVALID",
      reason: "CONSENT_REQUIRED",
      status: 400,
      contract_version: WEBSITE_LEAD_CONTRACT_VERSION,
    };
  }

  const mappingsConfigured = await loadFieldMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const mappings =
    mappingsConfigured.length > 0
      ? mappingsConfigured
      : [...DEFAULT_WEBSITE_LEAD_MAPPINGS];
  const mapped = applyFieldMappings(payload, mappings);

  const externalLeadId =
    String(payload.request_id ?? payload.idempotency_key ?? payload.external_submission_id ?? "").trim() ||
    input.idempotencyKey?.trim() ||
    null;
  if (externalLeadId && externalLeadId.length > 200) {
    return { ok: false, result: "INVALID", reason: "IDEMPOTENCY_KEY_TOO_LONG", status: 400 };
  }
  const formOrCampaign = websiteLeadFormOrCampaign(payload, mapped.formOrCampaign);
  const idempotencyKey = externalLeadId
    ? `website:${externalLeadId}`
    : websiteContentIdempotencyKey({
        mobile: mapped.mobile,
        email: mapped.email,
        programme: mapped.programmeCode ?? mapped.offeringCode ?? null,
        formOrCampaign,
      });

  const enquirySummary = enrichWebsiteEnquirySummary(mapped.enquirySummary, attribution);

  const result = await processAdmissionLeadIntake({
    institutionId: input.institutionId,
    provider: "WEBSITE_API",
    integrationId: integration.id,
    idempotencyKey,
    externalLeadId,
    formOrCampaign,
    source: defaultSourceForProvider("WEBSITE_API"),
    firstName: mapped.firstName ?? "",
    lastName: mapped.lastName ?? "",
    middleName: mapped.middleName,
    mobile: mapped.mobile ?? "",
    email: mapped.email,
    programmeCode: mapped.programmeCode,
    offeringCode: mapped.offeringCode,
    // UUID-only; intake resolves within the path institution. Never trust body institution.
    programmeId: optionalClientUuid(payload.programme_id),
    admissionProgramOfferingId: optionalClientUuid(payload.offering_id),
    enquirySummary,
    receivedAt:
      typeof payload.submitted_at === "string" && payload.submitted_at.trim()
        ? payload.submitted_at.trim()
        : new Date().toISOString(),
    receiptRef: attribution.receiptRef,
    metadata: {
      contract_version: WEBSITE_LEAD_CONTRACT_VERSION,
      consent_state: attribution.consentState,
    },
  });

  // Existing lead ids are never disclosed to the public caller.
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
    // Receipt not durable — the caller must retry.
    return withVendorAck(
      { ok: false, result: "FAILED", reason: "TEMPORARILY_UNAVAILABLE", status: 503 },
      { ...result, result: "FAILED" },
    );
  }
  // Durable receipt; processing is in flight or queued for automatic retry.
  return withVendorAck(
    { ok: true, result: "RECEIVED", reason: "QUEUED", status: 202 },
    { ...result, result: result.result === "RECEIVED" ? "RECEIVED" : "PROCESSING" },
  );
}

/**
 * Deterministic key for submissions without a request id: identical content
 * on the same UTC day replays the stored outcome instead of creating
 * receipt noise (the duplicate engine still guards lead creation).
 */
export function websiteContentIdempotencyKey(input: {
  mobile?: string | null;
  email?: string | null;
  programme?: string | null;
  formOrCampaign?: string | null;
  now?: Date;
}) {
  const day = (input.now ?? new Date()).toISOString().slice(0, 10);
  const material = [
    canonicalIntakeMobile(input.mobile),
    normalizeIntakeEmail(input.email) ?? "",
    (input.programme ?? "").trim().toLowerCase(),
    (input.formOrCampaign ?? "").trim().toLowerCase(),
    day,
  ].join("|");
  return `website:auto:${createHash("sha256").update(material).digest("hex").slice(0, 40)}`;
}

export { MAX_BODY_BYTES as WEBSITE_LEAD_API_MAX_BYTES, DEFAULT_WEBSITE_LEAD_MAPPINGS as DEFAULT_WEBSITE_MAPPINGS };
