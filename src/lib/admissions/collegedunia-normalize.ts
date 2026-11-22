/**
 * Collegedunia lead payload normalization (pure — safe for unit tests).
 *
 * Field names are isolated here so partner contract changes do not require
 * CRM intake changes. Contract status: PROPOSED until Collegedunia confirms.
 */

import {
  applyFieldMappings,
  type MappedIntakeFields,
} from "@/lib/admissions/lead-intake-helpers";
import type { AdmissionIntakeReceiptRef } from "@/types/admissions";

/** Contract version returned to integrators for support/debugging. */
export const COLLEGEDUNIA_LEAD_CONTRACT_VERSION = "2026-11-20.proposed.v1";

export const COLLEGEDUNIA_PROVIDER = "COLLEGEDUNIA" as const;
export const COLLEGEDUNIA_DEFAULT_SOURCE = "COLLEGEDUNIA" as const;

/**
 * Default external → ISSM field map (proposed partner JSON).
 * Institution Hub mappings override these when configured.
 */
export const DEFAULT_COLLEGEDUNIA_LEAD_MAPPINGS: ReadonlyArray<{
  external_field: string;
  issm_field: string;
}> = [
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "mobile", issm_field: "mobile" },
  { external_field: "phone", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
  { external_field: "course", issm_field: "programme_code" },
  { external_field: "programme", issm_field: "programme_code" },
  { external_field: "programme_code", issm_field: "programme_code" },
  { external_field: "utm_campaign", issm_field: "external_form_or_campaign" },
  { external_field: "campaign", issm_field: "external_form_or_campaign" },
];

/** Privileged keys that clients must never use to override server scope. */
export const COLLEGEDUNIA_PRIVILEGED_PAYLOAD_KEYS = [
  "institution_id",
  "institutionId",
  "assigned_to_user_id",
  "assignedToUserId",
  "preferred_assignee_id",
  "preferredAssigneeId",
  "force_unassigned",
  "forceUnassigned",
  "vendor_id",
  "vendorId",
  "source",
  "lead_id",
  "leadId",
  "api_key",
  "apiKey",
  "service_role_key",
  "serviceRoleKey",
] as const;

export type CollegeduniaConsentState = "granted" | "denied" | "unknown";

export type CollegeduniaNormalizedLead = {
  externalLeadId: string;
  firstName: string;
  lastName: string;
  middleName?: string | null;
  mobile: string;
  email?: string | null;
  /** Raw course string from partner (always retained for enquiry when present). */
  courseRaw: string | null;
  /**
   * Programme code passed to intake. Null when unmapped so intake creates a
   * programme-neutral lead (unknown codes must not be forwarded — they INVALID).
   */
  programmeCode: string | null;
  city: string | null;
  state: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  enquirySummary: string | null;
  consentState: CollegeduniaConsentState;
  consentTimestamp: string | null;
  receivedAt: string | null;
};

function asTrimmedString(value: unknown, max = 500): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number" && Number.isFinite(value)) return String(value).slice(0, max);
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, max) : null;
  }
  return null;
}

/**
 * Removes privileged override attempts from a copy of the payload.
 * Original request object is not mutated.
 */
export function sanitizeCollegeduniaLeadPayload(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...payload };
  for (const key of COLLEGEDUNIA_PRIVILEGED_PAYLOAD_KEYS) {
    delete clean[key];
  }
  return clean;
}

function resolveConsent(payload: Record<string, unknown>): {
  state: CollegeduniaConsentState;
  timestamp: string | null;
} {
  const raw = payload.consent_given ?? payload.consent ?? payload.marketing_consent;
  const timestamp =
    asTrimmedString(payload.consent_timestamp, 64) ??
    asTrimmedString(payload.consent_at, 64);

  if (raw === undefined || raw === null || raw === "") {
    return { state: "unknown", timestamp };
  }
  if (raw === false || raw === 0 || raw === "0" || raw === "false" || raw === "no") {
    return { state: "denied", timestamp };
  }
  if (raw === true || raw === 1 || raw === "1" || raw === "true" || raw === "yes") {
    return { state: "granted", timestamp };
  }
  if (typeof raw === "string" && raw.trim()) {
    return { state: "granted", timestamp };
  }
  return { state: "unknown", timestamp };
}

function buildEnquirySummary(input: {
  mappedSummary?: string | null;
  courseRaw: string | null;
  city: string | null;
  state: string | null;
}): string | null {
  const parts: string[] = [];
  const base = (input.mappedSummary ?? "").trim();
  if (base) parts.push(base);
  if (input.courseRaw) parts.push(`Course interest: ${input.courseRaw}`);
  if (input.city) parts.push(`City: ${input.city}`);
  if (input.state) parts.push(`State: ${input.state}`);
  if (parts.length === 0) return null;
  return parts.join(" | ").slice(0, 2000);
}

/**
 * Resolves partner course against integration programme mappings.
 * Returns the internal programme code when uniquely mapped; otherwise null
 * (programme-neutral) while retaining the raw course for enquiry text.
 */
export function resolveCollegeduniaProgrammeCode(input: {
  courseRaw: string | null;
  mappedProgrammeCode: string | null | undefined;
  programmeMaps: Array<{
    external_value: string;
    programme_code: string | null;
  }>;
}): { programmeCode: string | null; mapped: boolean } {
  const candidates = [input.courseRaw, input.mappedProgrammeCode]
    .map((v) => (v ?? "").trim())
    .filter(Boolean);
  if (candidates.length === 0) return { programmeCode: null, mapped: false };

  for (const candidate of candidates) {
    const hit = input.programmeMaps.find(
      (row) =>
        String(row.external_value ?? "")
          .trim()
          .toLowerCase() === candidate.toLowerCase(),
    );
    if (hit?.programme_code) {
      return { programmeCode: String(hit.programme_code).trim() || null, mapped: true };
    }
  }

  // Unmapped: never forward raw course as programme_code (would INVALID).
  return { programmeCode: null, mapped: false };
}

export function normalizeCollegeduniaLeadPayload(
  payload: Record<string, unknown>,
  mappings: Array<{ external_field: string; issm_field: string }>,
  programmeMaps: Array<{
    external_value: string;
    programme_code: string | null;
  }> = [],
): {
  mapped: MappedIntakeFields;
  normalized: CollegeduniaNormalizedLead | null;
  error?: string;
} {
  const mapped = applyFieldMappings(payload, mappings);

  const externalLeadId =
    asTrimmedString(payload.external_lead_id, 200) ??
    asTrimmedString(payload.request_id, 200) ??
    asTrimmedString(payload.idempotency_key, 200) ??
    asTrimmedString(payload.lead_id, 200);

  if (!externalLeadId) {
    return { mapped, normalized: null, error: "MISSING_EXTERNAL_LEAD_ID" };
  }
  if (externalLeadId.length > 200) {
    return { mapped, normalized: null, error: "EXTERNAL_LEAD_ID_TOO_LONG" };
  }

  const courseRaw =
    asTrimmedString(payload.course, 200) ??
    asTrimmedString(payload.programme, 200) ??
    (mapped.programmeCode ? mapped.programmeCode.slice(0, 200) : null);

  const city = asTrimmedString(payload.city, 80) ?? asTrimmedString(payload.city_name, 80);
  const state = asTrimmedString(payload.state, 80) ?? asTrimmedString(payload.state_name, 80);
  const utmMedium =
    asTrimmedString(payload.utm_medium, 200) ?? asTrimmedString(payload.medium, 200);
  const utmCampaign =
    asTrimmedString(mapped.formOrCampaign, 200) ??
    asTrimmedString(payload.utm_campaign, 200) ??
    asTrimmedString(payload.campaign, 200);

  const programme = resolveCollegeduniaProgrammeCode({
    courseRaw,
    mappedProgrammeCode: mapped.programmeCode,
    programmeMaps,
  });

  const consent = resolveConsent(payload);
  const receivedAt =
    asTrimmedString(payload.submitted_at, 64) ??
    asTrimmedString(payload.received_at, 64) ??
    asTrimmedString(payload.submission_timestamp, 64);

  return {
    mapped,
    normalized: {
      externalLeadId,
      firstName: mapped.firstName ?? "",
      lastName: mapped.lastName ?? "",
      middleName: mapped.middleName,
      mobile: mapped.mobile ?? "",
      email: mapped.email,
      courseRaw,
      programmeCode: programme.programmeCode,
      city,
      state,
      utmMedium,
      utmCampaign,
      enquirySummary: buildEnquirySummary({
        mappedSummary: mapped.enquirySummary,
        courseRaw,
        city,
        state,
      }),
      consentState: consent.state,
      consentTimestamp: consent.timestamp,
      receivedAt,
    },
  };
}

export function collegeduniaReceiptRef(lead: CollegeduniaNormalizedLead): AdmissionIntakeReceiptRef {
  const ref: AdmissionIntakeReceiptRef = {
    contract_version: COLLEGEDUNIA_LEAD_CONTRACT_VERSION,
    channel: "collegedunia",
    provider: COLLEGEDUNIA_PROVIDER,
    external_lead_id: lead.externalLeadId,
    consent_state: lead.consentState,
  };
  if (lead.consentTimestamp) ref.consent_timestamp = lead.consentTimestamp;
  if (lead.utmMedium) ref.utm_medium = lead.utmMedium;
  if (lead.utmCampaign) ref.utm_campaign = lead.utmCampaign;
  if (lead.city) ref.city = lead.city;
  if (lead.state) ref.state = lead.state;
  if (lead.courseRaw) ref.course = lead.courseRaw;
  if (lead.receivedAt) ref.submitted_at = lead.receivedAt;
  return ref;
}
