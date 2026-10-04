/**
 * Pure lead-intake helpers (safe to import from unit tests).
 * Server intake orchestration lives in src/server/services/admissions/lead-intake.ts.
 */

import {
  ADMISSION_LEAD_SOURCES,
  type AdmissionLeadSource,
} from "@/types/admissions";

export function normalizeIntakeMobile(value: string) {
  return value.replace(/\D/g, "");
}

/**
 * Canonical mobile used for storage and duplicate detection. Mirrors the SQL
 * function public.admissions_canonical_mobile — keep both in sync.
 * Digits only; an international "00" prefix is dropped; India is the default
 * country: 12 digits starting 91 and 11 digits starting 0 become the 10-digit
 * national number. Other international numbers keep their full digit string.
 */
export function canonicalIntakeMobile(value: string | null | undefined) {
  let digits = (value ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

export function normalizeIntakeEmail(value: string | null | undefined) {
  const next = (value ?? "").trim().toLowerCase();
  return next.length > 0 ? next : null;
}

export function isValidIntakeEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isValidIntakeSource(value: string): value is AdmissionLeadSource {
  return (ADMISSION_LEAD_SOURCES as readonly string[]).includes(value);
}

/**
 * Accept seeded enum sources and institution catalogue codes (e.g. VENDOR_ALPHA).
 * Free-text is normalized by resolveIntakeSource before this check runs.
 */
export function isAcceptableIntakeSourceCode(value: string): boolean {
  if (isValidIntakeSource(value)) return true;
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(value);
}

const SOURCE_ALIASES: Record<string, AdmissionLeadSource> = {
  FACEBOOK: "META_LEAD_ADS",
  FB: "META_LEAD_ADS",
  INSTAGRAM: "META_LEAD_ADS",
  META: "META_LEAD_ADS",
  META_ADS: "META_LEAD_ADS",
  FACEBOOK_ADS: "META_LEAD_ADS",
  GOOGLE: "GOOGLE_ADS",
  GOOGLE_AD: "GOOGLE_ADS",
  ADWORDS: "GOOGLE_ADS",
  GOOGLE_SHEET: "GOOGLE_SHEETS",
  SHEETS: "GOOGLE_SHEETS",
  WEB: "WEBSITE",
  WEBSITE_FORM: "WEBSITE",
  WALKIN: "WALK_IN",
  CALL: "PHONE",
  TELEPHONE: "PHONE",
  EVENT: "COLLEGE_EVENT",
  SOCIAL: "SOCIAL_MEDIA",
  IMPORT: "MANUAL_IMPORT",
  EXCEL: "MANUAL_IMPORT",
};

/**
 * Maps a free-text provider/vendor source value onto a catalogue source code.
 * Prefers seeded enum codes + aliases; otherwise returns the normalized code
 * so institution vendor sources (e.g. VENDOR_ALPHA) can resolve against the master.
 * Returns null only when empty.
 */
export function resolveIntakeSource(value: string | null | undefined): string | null {
  const key = (value ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  if (!key) return null;
  if (isValidIntakeSource(key)) return key;
  return SOURCE_ALIASES[key] ?? key;
}

/** Escapes LIKE/ILIKE wildcards so external values match literally. */
export function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function splitFullName(fullName: string): {
  firstName: string;
  lastName: string;
  middleName: string | null;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "", middleName: null };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: parts[0]!, middleName: null };
  if (parts.length === 2) return { firstName: parts[0]!, lastName: parts[1]!, middleName: null };
  return {
    firstName: parts[0]!,
    lastName: parts[parts.length - 1]!,
    middleName: parts.slice(1, -1).join(" "),
  };
}

export type MappedIntakeFields = {
  firstName?: string;
  lastName?: string;
  middleName?: string | null;
  fullName?: string;
  mobile?: string;
  email?: string | null;
  programmeCode?: string | null;
  offeringCode?: string | null;
  source?: string | null;
  enquirySummary?: string | null;
  formOrCampaign?: string | null;
};

/**
 * Applies field mappings (external key → ISSM field) to a raw provider payload.
 * Unknown / ignore mappings are skipped. Does not invent values.
 */
export function applyFieldMappings(
  raw: Record<string, unknown>,
  mappings: Array<{ external_field: string; issm_field: string }>,
): MappedIntakeFields {
  const out: MappedIntakeFields = {};
  for (const mapping of mappings) {
    if (mapping.issm_field === "ignore") continue;
    const rawValue = raw[mapping.external_field];
    if (rawValue === undefined || rawValue === null) continue;
    const value = String(rawValue).trim();
    if (!value) continue;
    switch (mapping.issm_field) {
      case "first_name":
        out.firstName = value;
        break;
      case "last_name":
        out.lastName = value;
        break;
      case "middle_name":
        out.middleName = value;
        break;
      case "full_name":
        out.fullName = value;
        break;
      case "mobile":
        out.mobile = value;
        break;
      case "email":
        out.email = value;
        break;
      case "programme_code":
        out.programmeCode = value;
        break;
      case "offering_code":
        out.offeringCode = value;
        break;
      case "source":
        out.source = value;
        break;
      case "enquiry_summary":
        out.enquirySummary = value;
        break;
      case "external_form_or_campaign":
        out.formOrCampaign = value;
        break;
      default:
        break;
    }
  }
  if ((!out.firstName || !out.lastName) && out.fullName) {
    const split = splitFullName(out.fullName);
    out.firstName = out.firstName || split.firstName;
    out.lastName = out.lastName || split.lastName;
    out.middleName = out.middleName ?? split.middleName;
  }
  return out;
}
