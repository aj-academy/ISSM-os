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

const MAX_BODY_BYTES = 32 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 60;

/** Simple in-memory rate limiter (per process). Survives within a warm instance. */
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT) return false;
  bucket.count += 1;
  return true;
}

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
  result?: AdmissionLeadIntakeResult["result"];
  leadId?: string | null;
  reason?: string | null;
  status: number;
};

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

  const rateKey = `${input.institutionId}:${input.clientIp ?? "unknown"}`;
  if (!checkRateLimit(rateKey)) {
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
    return { ok: false, reason: "UNAUTHORIZED", status: 401 };
  }

  // Reject spoofed source values from public clients — force WEBSITE.
  const mappingsConfigured = await loadFieldMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const mappings =
    mappingsConfigured.length > 0 ? mappingsConfigured : DEFAULT_WEBSITE_MAPPINGS;
  const mapped = applyFieldMappings(input.payload, mappings);

  const externalLeadId =
    String(input.payload.request_id ?? input.payload.idempotency_key ?? "").trim() ||
    input.idempotencyKey ||
    null;
  const idempotencyKey =
    externalLeadId ||
    `website:${input.institutionId}:${mapped.mobile ?? ""}:${mapped.email ?? ""}:${Date.now()}`;

  const result = await processAdmissionLeadIntake({
    institutionId: input.institutionId,
    provider: "WEBSITE_API",
    integrationId: integration.id,
    idempotencyKey,
    externalLeadId,
    formOrCampaign: String(input.payload.form_id ?? input.payload.page ?? "").trim() || null,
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

  // Minimal safe response — no internal error detail beyond result codes.
  if (result.result === "CREATED") {
    return { ok: true, result: "CREATED", leadId: result.leadId, status: 201 };
  }
  if (result.result === "DUPLICATE") {
    return {
      ok: true,
      result: "DUPLICATE",
      leadId: result.existingLeadId,
      reason: "DUPLICATE",
      status: 200,
    };
  }
  if (result.result === "INVALID") {
    return { ok: false, result: "INVALID", reason: result.reason, status: 400 };
  }
  return { ok: false, result: "FAILED", reason: "FAILED", status: 500 };
}

export { MAX_BODY_BYTES as WEBSITE_LEAD_API_MAX_BYTES };
