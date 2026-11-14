/**
 * Website → Admissions CRM lead contract (v1).
 *
 * Pure helpers shared by the public Website Lead API and unit tests.
 * Institution scope is always the path/API-key tenant — never a client body field.
 */

import type { AdmissionIntakeReceiptRef } from "@/types/admissions";

/** Contract version returned to integrators for support/debugging. */
export const WEBSITE_LEAD_CONTRACT_VERSION = "2026-11-11.v1";

/**
 * Default external → ISSM field map.
 * Includes canonical JSON names plus observed Forminator field names on issm.in.
 * Institution Hub mappings override these when configured.
 */
export const DEFAULT_WEBSITE_LEAD_MAPPINGS: ReadonlyArray<{
  external_field: string;
  issm_field: string;
}> = [
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "name", issm_field: "full_name" },
  { external_field: "name-1", issm_field: "full_name" },
  { external_field: "mobile", issm_field: "mobile" },
  { external_field: "phone", issm_field: "mobile" },
  { external_field: "phone-1", issm_field: "mobile" },
  { external_field: "phone-2", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
  { external_field: "email-1", issm_field: "email" },
  { external_field: "programme_code", issm_field: "programme_code" },
  { external_field: "programme", issm_field: "programme_code" },
  { external_field: "course", issm_field: "programme_code" },
  { external_field: "select-1", issm_field: "programme_code" },
  { external_field: "offering_code", issm_field: "offering_code" },
  { external_field: "enquiry_summary", issm_field: "enquiry_summary" },
  { external_field: "message", issm_field: "enquiry_summary" },
  { external_field: "textarea-1", issm_field: "enquiry_summary" },
  { external_field: "form_id", issm_field: "external_form_or_campaign" },
];

/** Privileged keys that clients must never use to override server scope. */
export const WEBSITE_LEAD_PRIVILEGED_PAYLOAD_KEYS = [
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

const ATTRIBUTION_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "gclid",
  "gbraid",
  "wbraid",
  "fbclid",
  "msclkid",
  "landing_page",
  "landing_page_url",
  "current_url",
  "page_url",
  "referrer",
  "referer_url",
  "referrer_url",
  "page",
  "form_id",
  "page_id",
  "enquiry_type",
  "department",
  "campus",
] as const;

export type WebsiteLeadConsentState = "granted" | "denied" | "unknown";

export type WebsiteLeadAttribution = {
  receiptRef: AdmissionIntakeReceiptRef;
  consentState: WebsiteLeadConsentState;
  consentTimestamp: string | null;
  landingPage: string | null;
  referrer: string | null;
  formId: string | null;
};

function asTrimmedString(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, 500) : null;
  }
  if (Array.isArray(value)) {
    const joined = value
      .map((part) => (typeof part === "string" || typeof part === "number" ? String(part).trim() : ""))
      .filter(Boolean)
      .join(",");
    return joined ? joined.slice(0, 500) : null;
  }
  return null;
}

function readNestedAttribution(payload: Record<string, unknown>): Record<string, unknown> {
  const nested = payload.attribution;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  return {};
}

/**
 * Removes privileged override attempts from a copy of the payload.
 * Original request object is not mutated.
 */
export function sanitizeWebsiteLeadPayload(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...payload };
  for (const key of WEBSITE_LEAD_PRIVILEGED_PAYLOAD_KEYS) {
    delete clean[key];
  }
  return clean;
}

function resolveConsent(payload: Record<string, unknown>): {
  state: WebsiteLeadConsentState;
  timestamp: string | null;
} {
  const raw =
    payload.consent_given ??
    payload.consent ??
    payload.marketing_consent ??
    payload["checkbox-1"] ??
    payload["checkbox-1[]"];

  const timestamp =
    asTrimmedString(payload.consent_timestamp) ??
    asTrimmedString(payload.consent_at) ??
    null;

  if (raw === undefined || raw === null || raw === "") {
    return { state: "unknown", timestamp };
  }
  if (raw === false || raw === 0 || raw === "0" || raw === "false" || raw === "no") {
    return { state: "denied", timestamp };
  }
  if (Array.isArray(raw) && raw.length === 0) {
    return { state: "denied", timestamp };
  }
  if (raw === true || raw === 1 || raw === "1" || raw === "true" || raw === "yes") {
    return { state: "granted", timestamp };
  }
  if (typeof raw === "string" && raw.trim()) {
    return { state: "granted", timestamp };
  }
  if (Array.isArray(raw) && raw.length > 0) {
    return { state: "granted", timestamp };
  }
  return { state: "unknown", timestamp };
}

/**
 * Captures only supplied attribution identifiers. Never fabricates campaign IDs.
 */
export function extractWebsiteLeadAttribution(
  payload: Record<string, unknown>,
): WebsiteLeadAttribution {
  const nested = readNestedAttribution(payload);
  const receiptRef: AdmissionIntakeReceiptRef = {
    contract_version: WEBSITE_LEAD_CONTRACT_VERSION,
    channel: "website",
  };

  for (const key of ATTRIBUTION_KEYS) {
    const value = asTrimmedString(payload[key] ?? nested[key]);
    if (!value) continue;
    if (key === "landing_page_url" || key === "current_url" || key === "page_url") {
      receiptRef.landing_page = receiptRef.landing_page ?? value.slice(0, 500);
      continue;
    }
    if (key === "referer_url" || key === "referrer_url") {
      receiptRef.referrer = receiptRef.referrer ?? value.slice(0, 500);
      continue;
    }
    if (key === "page") {
      receiptRef.page = value.slice(0, 200);
      continue;
    }
    receiptRef[key] = value;
  }

  const consent = resolveConsent(payload);
  receiptRef.consent_state = consent.state;
  if (consent.timestamp) receiptRef.consent_timestamp = consent.timestamp.slice(0, 64);

  const submittedAt = asTrimmedString(payload.submitted_at ?? payload.submission_timestamp);
  if (submittedAt) receiptRef.submitted_at = submittedAt.slice(0, 64);

  return {
    receiptRef,
    consentState: consent.state,
    consentTimestamp: consent.timestamp,
    landingPage: typeof receiptRef.landing_page === "string" ? receiptRef.landing_page : null,
    referrer: typeof receiptRef.referrer === "string" ? receiptRef.referrer : null,
    formId: typeof receiptRef.form_id === "string" ? receiptRef.form_id : null,
  };
}

/**
 * Appends a short non-sensitive attribution note to the enquiry summary.
 */
export function enrichWebsiteEnquirySummary(
  summary: string | null | undefined,
  attribution: WebsiteLeadAttribution,
): string | null {
  const base = (summary ?? "").trim();
  const bits: string[] = [];
  if (attribution.formId) bits.push(`form:${attribution.formId}`);
  if (attribution.consentState !== "unknown") bits.push(`consent:${attribution.consentState}`);
  const utmSource = attribution.receiptRef.utm_source;
  if (typeof utmSource === "string" && utmSource) bits.push(`utm_source:${utmSource}`);
  if (bits.length === 0) return base || null;
  const note = `[website ${bits.join(" ")}]`;
  if (!base) return note;
  if (base.includes(note)) return base;
  return `${base} ${note}`.slice(0, 2000);
}

export function websiteLeadFormOrCampaign(
  payload: Record<string, unknown>,
  mappedFormOrCampaign?: string | null,
): string | null {
  return (
    (mappedFormOrCampaign ?? "").trim() ||
    asTrimmedString(payload.form_id) ||
    asTrimmedString(payload.page) ||
    asTrimmedString(payload.form_name) ||
    null
  );
}

/**
 * Only accept UUID-looking offering/programme ids from the client.
 * Non-UUID strings are ignored (never used to override tenant data).
 */
export function optionalClientUuid(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}
