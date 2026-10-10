import "server-only";

import { createHash } from "node:crypto";

import {
  applyFieldMappings,
  canonicalIntakeMobile,
  normalizeIntakeEmail,
} from "@/lib/admissions/lead-intake-helpers";
import { buildVendorMachineAcknowledgement } from "@/lib/admissions/vendor-acknowledgement";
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

const DEFAULT_WEBSITE_MAPPINGS = [
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "name", issm_field: "full_name" },
  { external_field: "mobile", issm_field: "mobile" },
  { external_field: "phone", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
  { external_field: "programme_code", issm_field: "programme_code" },
  { external_field: "programme", issm_field: "programme_code" },
  { external_field: "offering_code", issm_field: "offering_code" },
  { external_field: "enquiry_summary", issm_field: "enquiry_summary" },
  { external_field: "message", issm_field: "enquiry_summary" },
];

export type WebsiteLeadApiResponse = {
  ok: boolean;
  result?: AdmissionLeadIntakeResult["result"] | "RECEIVED";
  leadId?: string | null;
  reason?: string | null;
  status: number;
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
    success: ack.success,
    receipt_id: ack.receipt_id,
    ack_status: ack.status,
    message: ack.message,
  };
}

/**
 * Public website / enquiry form lead API.
 * Authenticated via per-institution API key (never service-role credentials).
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

  const mappingsConfigured = await loadFieldMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const mappings =
    mappingsConfigured.length > 0 ? mappingsConfigured : DEFAULT_WEBSITE_MAPPINGS;
  const mapped = applyFieldMappings(input.payload, mappings);

  const externalLeadId =
    String(input.payload.request_id ?? input.payload.idempotency_key ?? "").trim() ||
    input.idempotencyKey?.trim() ||
    null;
  if (externalLeadId && externalLeadId.length > 200) {
    return { ok: false, result: "INVALID", reason: "IDEMPOTENCY_KEY_TOO_LONG", status: 400 };
  }
  const formOrCampaign = String(input.payload.form_id ?? input.payload.page ?? "").trim() || null;
  const idempotencyKey = externalLeadId
    ? `website:${externalLeadId}`
    : websiteContentIdempotencyKey({
        mobile: mapped.mobile,
        email: mapped.email,
        programme: mapped.programmeCode ?? mapped.offeringCode ?? null,
        formOrCampaign,
      });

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
    programmeId:
      typeof input.payload.programme_id === "string" ? input.payload.programme_id : null,
    admissionProgramOfferingId:
      typeof input.payload.offering_id === "string" ? input.payload.offering_id : null,
    enquirySummary: mapped.enquirySummary,
    receivedAt: new Date().toISOString(),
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

export { MAX_BODY_BYTES as WEBSITE_LEAD_API_MAX_BYTES };
