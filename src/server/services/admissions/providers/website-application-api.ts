import "server-only";

import {
  applyFieldMappings,
  canonicalIntakeMobile,
  normalizeIntakeEmail,
} from "@/lib/admissions/lead-intake-helpers";
import {
  DEFAULT_WEBSITE_APPLICATION_MAPPINGS,
  evaluateWebsiteApplicationPayment,
  extractWebsiteAwardingUniversityPreference,
  mergeWithDefaultApplicationMappings,
  resolveWebsiteAwardingUniversityOption,
  type AwardingUniversityOption,
} from "@/lib/admissions/website-application-contract";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  loadFieldMappingsForIntake,
  loadIntegrationForWebhook,
  loadIntegrationSecrets,
  safeTimingEqual,
} from "@/server/services/admissions/integrations";
import {
  processAdmissionApplicationIntake,
  saveAdmissionApplicationIntakeReceipt,
} from "@/server/services/admissions/application-intake";
import { resolveOfferingForInstitution } from "@/server/services/admissions/application-offering-resolver";
import {
  consumeAdmissionApiRateLimit,
  websiteLeadRateBucketKey,
} from "@/server/services/admissions/rate-limit";

const MAX_BODY_BYTES = 48 * 1024;

export type WebsiteApplicationApiResponse = {
  ok: boolean;
  result?: string;
  applicationId?: string | null;
  applicationNumber?: string | null;
  applicantId?: string | null;
  linkedLeadId?: string | null;
  linkedLeadNumber?: string | null;
  paymentVerified?: boolean;
  paymentStatus?: "PAID" | "UNVERIFIED" | "FAILED" | null;
  paymentReference?: string | null;
  reason?: string | null;
  status: number;
};

/**
 * Admin mappings win. Built-in defaults still apply for ISSM fields the admin has not
 * mapped and external fields the admin has not configured, so a partial mapping
 * (e.g. only `student_phone` → mobile) does not silently drop offering/programme codes.
 */
export function mergeWithDefaultMappings(
  configured: Array<{ external_field: string; issm_field: string }>,
): Array<{ external_field: string; issm_field: string }> {
  return mergeWithDefaultApplicationMappings(configured);
}

export { DEFAULT_WEBSITE_APPLICATION_MAPPINGS as DEFAULT_APPLICATION_MAPPINGS };

function statusForFailure(result: "INVALID" | "FAILED_MAPPING" | "AMBIGUOUS"): number {
  if (result === "AMBIGUOUS") return 409;
  if (result === "FAILED_MAPPING") return 422;
  return 400;
}

async function listActiveOfferingUniversities(
  institutionId: string,
  offeringId: string,
): Promise<
  | { ok: true; options: AwardingUniversityOption[] }
  | { ok: false; permissionDenied: boolean }
> {
  const service = createServiceRoleClient();
  const { data: mappings, error: mappingsError } = await service
    .from("admission_program_offering_universities")
    .select("awarding_university_id")
    .eq("institution_id", institutionId)
    .eq("admission_program_offering_id", offeringId)
    .eq("status", "ACTIVE");
  if (mappingsError) {
    const detail = mappingsError.message ?? "";
    return {
      ok: false,
      permissionDenied:
        mappingsError.code === "42501" || /permission denied/i.test(detail),
    };
  }
  const ids = [
    ...new Set(
      (mappings ?? [])
        .map((row) => String(row.awarding_university_id ?? "").trim())
        .filter(Boolean),
    ),
  ];
  if (ids.length === 0) return { ok: true, options: [] };
  const { data: universities, error: universitiesError } = await service
    .from("admission_awarding_universities")
    .select("id, code, name")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("id", ids);
  if (universitiesError) {
    const detail = universitiesError.message ?? "";
    return {
      ok: false,
      permissionDenied:
        universitiesError.code === "42501" || /permission denied/i.test(detail),
    };
  }
  return {
    ok: true,
    options: (universities ?? []).map((u) => ({
      id: String(u.id),
      code: String(u.code ?? ""),
      name: String(u.name ?? ""),
    })),
  };
}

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
    return { ok: false, reason: "UNAUTHORIZED", status: 401 };
  }

  const mappingsConfigured = await loadFieldMappingsForIntake(
    input.institutionId,
    integration.id,
  );
  const mappings = mergeWithDefaultMappings(mappingsConfigured);
  const mapped = applyFieldMappings(input.payload, mappings);

  const firstName = (mapped.firstName ?? "").trim();
  const lastName = (mapped.lastName ?? "").trim();
  const mobile = canonicalIntakeMobile(mapped.mobile ?? "");
  const email = normalizeIntakeEmail(mapped.email);
  const dateOfBirth =
    String(input.payload.date_of_birth ?? input.payload.dob ?? "").trim() || null;

  const offeringReference = {
    offeringId: String(input.payload.offering_id ?? "").trim(),
    offeringCode: (mapped.offeringCode ?? "").trim(),
    programmeCode: (mapped.programmeCode ?? "").trim(),
  };

  const idempotencyKey = input.idempotencyKey?.trim() || null;
  const externalSubmissionId =
    String(input.payload.external_submission_id ?? input.payload.request_id ?? "").trim() ||
    idempotencyKey ||
    null;

  // Failure receipts keep the normalized identity so the intake inbox can retry
  // after an admin chooses an offering (without re-running field mappings).
  const failurePayload: Record<string, unknown> = {
    ...input.payload,
    _normalized: {
      firstName,
      lastName,
      mobile,
      email,
      dateOfBirth,
      offeringId: offeringReference.offeringId || null,
      offeringCode: offeringReference.offeringCode || null,
      programmeCode: offeringReference.programmeCode || null,
    },
  };

  const recordFailure = (
    result: "INVALID" | "FAILED_MAPPING" | "AMBIGUOUS",
    reason: string,
  ) =>
    saveAdmissionApplicationIntakeReceipt({
      institutionId: input.institutionId,
      channel: "EXTERNAL_WEBSITE",
      idempotencyKey,
      externalSubmissionId,
      payload: failurePayload,
      result,
      reason,
    });

  const payment = evaluateWebsiteApplicationPayment(input.payload);
  if (!payment.allowed) {
    const reason = payment.reason ?? "PAYMENT_NOT_VERIFIED";
    await recordFailure("INVALID", reason);
    return {
      ok: false,
      result: "INVALID",
      reason,
      paymentVerified: false,
      paymentStatus: "FAILED",
      status: 400,
    };
  }

  const resolution = await resolveOfferingForInstitution({
    institutionId: input.institutionId,
    integrationId: integration.id,
    reference: offeringReference,
  });
  if (!resolution.ok) {
    await recordFailure(resolution.result, resolution.reason);
    return {
      ok: false,
      result: resolution.result,
      reason: resolution.reason,
      status: statusForFailure(resolution.result),
    };
  }

  const universityPreference = extractWebsiteAwardingUniversityPreference(input.payload);
  let awardingUniversityId: string | null = null;
  if (universityPreference !== null) {
    const offeringUniversities = await listActiveOfferingUniversities(
      input.institutionId,
      resolution.offeringId,
    );
    if (!offeringUniversities.ok) {
      return {
        ok: false,
        result: "INTERNAL_ERROR",
        reason: offeringUniversities.permissionDenied
          ? "AWARDING_UNIVERSITY_LOOKUP_PERMISSION_DENIED"
          : "INTERNAL_ERROR",
        status: 500,
      };
    }
    const universityMatch = resolveWebsiteAwardingUniversityOption(
      universityPreference,
      offeringUniversities.options,
    );
    if (!universityMatch.ok) {
      await recordFailure(universityMatch.result, universityMatch.reason);
      return {
        ok: false,
        result: universityMatch.result,
        reason: universityMatch.reason,
        status: statusForFailure(universityMatch.result),
      };
    }
    awardingUniversityId = universityMatch.awardingUniversityId;
  }

  const result = await processAdmissionApplicationIntake({
    institutionId: input.institutionId,
    channel: "EXTERNAL_WEBSITE",
    firstName,
    lastName,
    email,
    mobile,
    dateOfBirth,
    admissionProgramOfferingId: resolution.offeringId,
    awardingUniversityId,
    externalSubmissionId,
    idempotencyKey,
    payload: input.payload,
    submit: true,
    verifiedPayment: {
      verified: payment.verified,
      status: payment.verified ? "PAID" : "UNVERIFIED",
      gateway: payment.gateway,
      gatewayStatusCode: payment.gatewayStatusCode,
      amountPaid: payment.amountPaid,
      currency: payment.currency,
      paymentReference: payment.paymentReference,
      bankRefNo: payment.bankRefNo,
      applicationRef: payment.applicationRef,
    },
  });

  if (result.outcome === "INVALID") {
    await recordFailure("INVALID", result.reason ?? "INVALID");
    return { ok: false, result: result.outcome, reason: result.reason, status: 400 };
  }

  return {
    ok: true,
    result: result.outcome,
    applicationId: result.applicationId,
    applicationNumber: result.applicationNumber,
    applicantId: result.applicantId,
    linkedLeadId: result.linkedLeadId ?? null,
    linkedLeadNumber: result.linkedLeadNumber ?? null,
    paymentVerified: result.paymentVerified ?? payment.verified,
    paymentStatus: result.paymentStatus ?? (payment.verified ? "PAID" : "UNVERIFIED"),
    paymentReference: result.paymentReference ?? payment.paymentReference,
    reason: result.reason,
    status: 200,
  };
}

export const WEBSITE_APPLICATION_API_MAX_BYTES = MAX_BODY_BYTES;
