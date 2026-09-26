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

export function isValidIntakeEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isValidIntakeSource(value: string): value is AdmissionLeadSource {
  return (ADMISSION_LEAD_SOURCES as readonly string[]).includes(value);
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
