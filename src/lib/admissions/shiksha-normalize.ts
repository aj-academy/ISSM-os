/**
 * Shiksha lead payload normalization (pure — safe for unit tests).
 *
 * Contract status: PROPOSED until Shiksha confirms final field names,
 * unique-lead-id key, consent, and timestamps.
 *
 * Initial mapping guide (ISSM owner):
 *   name → full_name, email → email, mobile → mobile,
 *   State → state, City → city,
 *   Faculty / Specialisation → enquiry metadata,
 *   source forced SHIKSHA; medium/campaign dynamic.
 */

import {
  applyFieldMappings,
  type MappedIntakeFields,
} from "@/lib/admissions/lead-intake-helpers";
import type { AdmissionIntakeReceiptRef } from "@/types/admissions";

/** Contract version returned to integrators for support/debugging. */
export const SHIKSHA_LEAD_CONTRACT_VERSION = "2026-11-30.proposed.v1";

export const SHIKSHA_PROVIDER = "SHIKSHA" as const;
export const SHIKSHA_DEFAULT_SOURCE = "SHIKSHA" as const;

/**
 * Default external → ISSM field map (proposed / owner reference).
 * Institution Hub mappings override these when configured.
 * Includes case variants for State/City as separate keys because
 * applyFieldMappings is case-sensitive on payload keys.
 */
export const DEFAULT_SHIKSHA_LEAD_MAPPINGS: ReadonlyArray<{
  external_field: string;
  issm_field: string;
}> = [
  { external_field: "name", issm_field: "full_name" },
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "candidate_name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "mobile", issm_field: "mobile" },
  { external_field: "phone", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
  { external_field: "email_address", issm_field: "email" },
  { external_field: "course", issm_field: "programme_code" },
  { external_field: "course_name", issm_field: "programme_code" },
  { external_field: "programme", issm_field: "programme_code" },
  { external_field: "programme_code", issm_field: "programme_code" },
  { external_field: "Faculty", issm_field: "enquiry_summary" },
  { external_field: "faculty", issm_field: "enquiry_summary" },
  { external_field: "Specialisation", issm_field: "enquiry_summary" },
  { external_field: "specialisation", issm_field: "enquiry_summary" },
  { external_field: "specialization", issm_field: "enquiry_summary" },
  { external_field: "utm_campaign", issm_field: "external_form_or_campaign" },
  { external_field: "campaign", issm_field: "external_form_or_campaign" },
  { external_field: "campaign_name", issm_field: "external_form_or_campaign" },
];

/** @deprecated Prefer DEFAULT_SHIKSHA_LEAD_MAPPINGS — kept for mock fixture callers. */
export const DEFAULT_SHIKSHA_MAPPINGS = DEFAULT_SHIKSHA_LEAD_MAPPINGS.map((row) => ({
  ...row,
}));

/** Privileged keys that clients must never use to override server scope. */
export const SHIKSHA_PRIVILEGED_PAYLOAD_KEYS = [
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
  "api_key",
  "apiKey",
  "service_role_key",
  "serviceRoleKey",
] as const;

/**
 * Keys that may carry the partner's unique lead id. Captured before sanitize.
 * `lead_id` / `leadId` are treated as partner external ids only — never as ISSM CRM ids.
 * Final preferred key still awaiting Shiksha confirmation (PARTNER_CONTRACT_GAP).
 */
export const SHIKSHA_EXTERNAL_ID_CANDIDATE_KEYS = [
  "external_lead_id",
  "enquiry_id",
  "request_id",
  "idempotency_key",
  "lead_id",
  "leadId",
] as const;

export type ShikshaConsentState = "granted" | "denied" | "unknown";

export type ShikshaNormalizedLead = {
  externalLeadId: string;
  firstName: string;
  lastName: string;
  middleName?: string | null;
  mobile: string;
  email?: string | null;
  courseRaw: string | null;
  /**
   * Programme code for intake. Null when unmapped (programme-neutral).
   * Unknown codes must not be forwarded — they INVALID at intake.
   */
  programmeCode: string | null;
  offeringCode?: string | null;
  city: string | null;
  state: string | null;
  faculty: string | null;
  specialisation: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  /** Alias used by mock fixture path. */
  campaign?: string | null;
  enquirySummary: string | null;
  consentState: ShikshaConsentState;
  consentTimestamp: string | null;
  receivedAt: string | null;
  originalPayload?: Record<string, unknown>;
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

/** Case-insensitive key lookup for partner payloads with mixed casing. */
function payloadValueCI(payload: Record<string, unknown>, ...keys: string[]): unknown {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(payload)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(payload, key) && payload[key] != null) {
      return payload[key];
    }
    const ci = lowerMap.get(key.toLowerCase());
    if (ci !== undefined && ci !== null) return ci;
  }
  return undefined;
}

/**
 * Capture partner external id before privileged sanitize.
 * Does not invent ids — returns null when none present.
 */
export function extractShikshaExternalLeadId(
  payload: Record<string, unknown>,
): string | null {
  for (const key of SHIKSHA_EXTERNAL_ID_CANDIDATE_KEYS) {
    const value = asTrimmedString(payload[key], 200);
    if (value) return value;
  }
  return null;
}

/**
 * Removes privileged override attempts from a copy of the payload.
 * Also strips lead_id/leadId after external id extraction so they cannot
 * reach intake as CRM overrides.
 */
export function sanitizeShikshaLeadPayload(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...payload };
  for (const key of SHIKSHA_PRIVILEGED_PAYLOAD_KEYS) {
    delete clean[key];
  }
  delete clean.lead_id;
  delete clean.leadId;
  return clean;
}

function resolveConsent(payload: Record<string, unknown>): {
  state: ShikshaConsentState;
  timestamp: string | null;
} {
  const raw = payloadValueCI(payload, "consent_given", "consent", "marketing_consent");
  const timestamp =
    asTrimmedString(payloadValueCI(payload, "consent_timestamp", "consent_at"), 64);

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
  faculty: string | null;
  specialisation: string | null;
}): string | null {
  const parts: string[] = [];
  const base = (input.mappedSummary ?? "").trim();
  if (base) parts.push(base);
  if (input.courseRaw) parts.push(`Course interest: ${input.courseRaw}`);
  if (input.faculty) parts.push(`Faculty: ${input.faculty}`);
  if (input.specialisation) parts.push(`Specialisation: ${input.specialisation}`);
  if (input.city) parts.push(`City: ${input.city}`);
  if (input.state) parts.push(`State: ${input.state}`);
  if (parts.length === 0) return null;
  return parts.join(" | ").slice(0, 2000);
}

/**
 * Resolves partner course against Integration Hub programme mappings.
 * Unmapped → programme-neutral (null) while retaining raw course in enquiry.
 */
export function resolveShikshaProgrammeCode(input: {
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

  return { programmeCode: null, mapped: false };
}

export function normalizeShikshaLeadPayload(
  payload: Record<string, unknown>,
  mappings: Array<{ external_field: string; issm_field: string }>,
  programmeMaps: Array<{
    external_value: string;
    programme_code: string | null;
  }> = [],
  options?: { preExtractedExternalLeadId?: string | null },
): {
  mapped: MappedIntakeFields;
  normalized: ShikshaNormalizedLead | null;
  error?: string;
} {
  const mapped = applyFieldMappings(payload, mappings);

  const externalLeadId =
    (options?.preExtractedExternalLeadId ?? null) ||
    extractShikshaExternalLeadId(payload);

  if (!externalLeadId) {
    return { mapped, normalized: null, error: "MISSING_EXTERNAL_LEAD_ID" };
  }
  if (externalLeadId.length > 200) {
    return { mapped, normalized: null, error: "EXTERNAL_LEAD_ID_TOO_LONG" };
  }

  const courseRaw =
    asTrimmedString(payloadValueCI(payload, "course", "course_name", "programme"), 200) ??
    (mapped.programmeCode ? mapped.programmeCode.slice(0, 200) : null);

  const city =
    asTrimmedString(payloadValueCI(payload, "City", "city", "city_name"), 80);
  const state =
    asTrimmedString(payloadValueCI(payload, "State", "state", "state_name"), 80);
  const faculty =
    asTrimmedString(payloadValueCI(payload, "Faculty", "faculty"), 200);
  const specialisation = asTrimmedString(
    payloadValueCI(payload, "Specialisation", "specialisation", "specialization"),
    200,
  );
  const utmMedium = asTrimmedString(
    payloadValueCI(payload, "utm_medium", "medium"),
    200,
  );
  const utmCampaign =
    asTrimmedString(mapped.formOrCampaign, 200) ??
    asTrimmedString(
      payloadValueCI(payload, "utm_campaign", "campaign", "campaign_name"),
      200,
    );

  const programme = resolveShikshaProgrammeCode({
    courseRaw,
    mappedProgrammeCode: mapped.programmeCode,
    programmeMaps,
  });

  const consent = resolveConsent(payload);
  const receivedAt = asTrimmedString(
    payloadValueCI(
      payload,
      "submitted_at",
      "received_at",
      "submission_timestamp",
      "created_at",
    ),
    64,
  );

  const enquirySummary = buildEnquirySummary({
    mappedSummary: mapped.enquirySummary,
    courseRaw,
    city,
    state,
    faculty,
    specialisation,
  });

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
      offeringCode: mapped.offeringCode,
      city,
      state,
      faculty,
      specialisation,
      utmMedium,
      utmCampaign,
      campaign: utmCampaign,
      enquirySummary,
      consentState: consent.state,
      consentTimestamp: consent.timestamp,
      receivedAt,
      originalPayload: payload,
    },
  };
}

/**
 * Mock Hub "Test Lead" path — reuses partner normalize with fixture-oriented defaults.
 */
export function normalizeShikshaFixturePayload(
  payload: Record<string, unknown>,
  mappings: Array<{ external_field: string; issm_field: string }>,
): {
  mapped: MappedIntakeFields;
  normalized: ShikshaNormalizedLead | null;
  error?: string;
} {
  return normalizeShikshaLeadPayload(payload, mappings, []);
}

export function shikshaReceiptRef(lead: ShikshaNormalizedLead): AdmissionIntakeReceiptRef {
  const ref: AdmissionIntakeReceiptRef = {
    contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
    channel: "shiksha",
    provider: SHIKSHA_PROVIDER,
    external_lead_id: lead.externalLeadId,
    consent_state: lead.consentState,
  };
  if (lead.consentTimestamp) ref.consent_timestamp = lead.consentTimestamp;
  if (lead.utmMedium) ref.utm_medium = lead.utmMedium;
  if (lead.utmCampaign) ref.utm_campaign = lead.utmCampaign;
  if (lead.city) ref.city = lead.city;
  if (lead.state) ref.state = lead.state;
  if (lead.courseRaw) ref.course = lead.courseRaw;
  if (lead.faculty) ref.faculty = lead.faculty;
  if (lead.specialisation) ref.specialisation = lead.specialisation;
  if (lead.receivedAt) ref.submitted_at = lead.receivedAt;
  return ref;
}
