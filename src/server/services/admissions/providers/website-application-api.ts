import "server-only";

import {
  applyFieldMappings,
  canonicalIntakeMobile,
  normalizeIntakeEmail,
} from "@/lib/admissions/lead-intake-helpers";
import {
  loadFieldMappingsForIntake,
  loadIntegrationForWebhook,
  loadIntegrationSecrets,
  safeTimingEqual,
} from "@/server/services/admissions/integrations";
import { processAdmissionApplicationIntake } from "@/server/services/admissions/application-intake";
import {
  consumeAdmissionApiRateLimit,
  websiteLeadRateBucketKey,
} from "@/server/services/admissions/rate-limit";
import { createServiceRoleClient } from "@/server/db/service-role-client";

const MAX_BODY_BYTES = 48 * 1024;

const DEFAULT_APPLICATION_MAPPINGS = [
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "name", issm_field: "full_name" },
  { external_field: "mobile", issm_field: "mobile" },
  { external_field: "phone", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
  { external_field: "offering_code", issm_field: "offering_code" },
  { external_field: "programme_code", issm_field: "programme_code" },
];

export type WebsiteApplicationApiResponse = {
  ok: boolean;
  result?: string;
  applicationId?: string | null;
  applicationNumber?: string | null;
  applicantId?: string | null;
  reason?: string | null;
  status: number;
};

export async function processWebsiteApplicationApi(input: {
  institutionId: string;
  apiKey: string | null;
  clientIp: string | null;
  contentLength: number | null;
  idempotencyKey: string | null;
  payload: Record<string, unknown>;
}): Promise<WebsiteApplicationApiResponse> {
  if (input.contentLength !== null && input.contentLength > MAX_BODY_BYTES) {
    return { ok: false, reason: "PAYLOAD_TOO_LARGE", status: 413 };
  }

  const allowed = await consumeAdmissionApiRateLimit({
    bucketKey: `app:${websiteLeadRateBucketKey(input.institutionId, input.clientIp)}`,
  });
  if (!allowed) return { ok: false, reason: "RATE_LIMITED", status: 429 };

  const integration = await loadIntegrationForWebhook({
    institutionId: input.institutionId,
    provider: "WEBSITE_API",
  });
  if (!integration) return { ok: false, reason: "NOT_FOUND", status: 404 };

  const secrets = await loadIntegrationSecrets(input.institutionId, integration.id);
  const expected = secrets.api_key ?? secrets.API_KEY ?? "";
  if (!expected || !input.apiKey || !safeTimingEqual(input.apiKey, expected)) {
    return { ok: false, reason: "UNAUTHORIZED", status: 401 };
  }

  const mappingsConfigured = await loadFieldMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const mappings =
    mappingsConfigured.length > 0 ? mappingsConfigured : DEFAULT_APPLICATION_MAPPINGS;
  const mapped = applyFieldMappings(input.payload, mappings);

  const firstName = (mapped.firstName ?? "").trim();
  const lastName = (mapped.lastName ?? "").trim();
  const mobile = canonicalIntakeMobile(mapped.mobile ?? "");
  const email = normalizeIntakeEmail(mapped.email);
  const dateOfBirth =
    String(input.payload.date_of_birth ?? input.payload.dob ?? "").trim() || null;

  let offeringId = String(input.payload.offering_id ?? "").trim();
  const offeringCode = (mapped.offeringCode ?? "").trim();
  const programmeCode = (mapped.programmeCode ?? "").trim();

  // admission_program_offerings has no code column — reject offering_code mapping explicitly.
  if (!offeringId && offeringCode) {
    return {
      ok: false,
      result: "INVALID",
      reason: "OFFERING_CODE_UNSUPPORTED",
      status: 400,
    };
  }

  if (!offeringId && programmeCode) {
    const service = createServiceRoleClient();
    const { data: programme } = await service
      .from("programmes")
      .select("id")
      .eq("institution_id", input.institutionId)
      .eq("code", programmeCode)
      .maybeSingle();
    if (!programme?.id) {
      return {
        ok: false,
        result: "INVALID",
        reason: "UNKNOWN_PROGRAMME",
        status: 400,
      };
    }
    const { data: offerings } = await service
      .from("admission_program_offerings")
      .select("id")
      .eq("institution_id", input.institutionId)
      .eq("programme_id", programme.id)
      .eq("status", "OPEN");
    const open = offerings ?? [];
    if (open.length === 0) {
      return {
        ok: false,
        result: "INVALID",
        reason: "UNKNOWN_OR_CLOSED_OFFERING",
        status: 400,
      };
    }
    if (open.length > 1) {
      return {
        ok: false,
        result: "INVALID",
        reason: "AMBIGUOUS_PROGRAMME_OFFERING",
        status: 400,
      };
    }
    offeringId = open[0]!.id as string;
  }

  const externalSubmissionId =
    String(input.payload.external_submission_id ?? input.payload.request_id ?? "").trim() ||
    input.idempotencyKey?.trim() ||
    null;

  const result = await processAdmissionApplicationIntake({
    institutionId: input.institutionId,
    channel: "EXTERNAL_WEBSITE",
    firstName,
    lastName,
    email,
    mobile,
    dateOfBirth,
    admissionProgramOfferingId: offeringId,
    externalSubmissionId,
    idempotencyKey: input.idempotencyKey,
    payload: input.payload,
    submit: true,
  });

  if (result.outcome === "INVALID") {
    return { ok: false, result: result.outcome, reason: result.reason, status: 400 };
  }

  return {
    ok: true,
    result: result.outcome,
    applicationId: result.applicationId,
    applicationNumber: result.applicationNumber,
    applicantId: result.applicantId,
    reason: result.reason,
    status: 200,
  };
}

export const WEBSITE_APPLICATION_API_MAX_BYTES = MAX_BODY_BYTES;
