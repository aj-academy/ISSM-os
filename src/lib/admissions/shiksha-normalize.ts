/**
 * Pure Shiksha fixture normalization (no server imports).
 * Live API parsing stays blocked until an official contract exists.
 */

import {
  applyFieldMappings,
  type MappedIntakeFields,
} from "@/lib/admissions/lead-intake-helpers";

export const DEFAULT_SHIKSHA_MAPPINGS = [
  { external_field: "candidate_name", issm_field: "full_name" },
  { external_field: "name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "mobile", issm_field: "mobile" },
  { external_field: "phone", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
  { external_field: "email_address", issm_field: "email" },
  { external_field: "course_name", issm_field: "programme_code" },
  { external_field: "programme", issm_field: "programme_code" },
  { external_field: "city", issm_field: "enquiry_summary" },
  { external_field: "city_name", issm_field: "enquiry_summary" },
  { external_field: "campaign", issm_field: "external_form_or_campaign" },
  { external_field: "campaign_name", issm_field: "external_form_or_campaign" },
];

export type ShikshaNormalizedLead = {
  externalLeadId: string;
  firstName: string;
  lastName: string;
  middleName?: string | null;
  mobile: string;
  email?: string | null;
  programmeCode?: string | null;
  offeringCode?: string | null;
  city?: string | null;
  campaign?: string | null;
  enquirySummary?: string | null;
  receivedAt?: string | null;
  originalPayload: Record<string, unknown>;
};

export function normalizeShikshaFixturePayload(
  payload: Record<string, unknown>,
  mappings: Array<{ external_field: string; issm_field: string }>,
): { mapped: MappedIntakeFields; normalized: ShikshaNormalizedLead | null; error?: string } {
  const mapped = applyFieldMappings(payload, mappings);
  const externalLeadId = String(
    payload.external_lead_id ?? payload.lead_id ?? payload.enquiry_id ?? "",
  ).trim();
  if (!externalLeadId) {
    return { mapped, normalized: null, error: "MISSING_EXTERNAL_LEAD_ID" };
  }
  if (externalLeadId.length > 200) {
    return { mapped, normalized: null, error: "EXTERNAL_LEAD_ID_TOO_LONG" };
  }

  const city = String(payload.city ?? payload.city_name ?? "").trim() || null;
  const enquiry = mapped.enquirySummary || (city ? `City: ${city}` : null);

  return {
    mapped,
    normalized: {
      externalLeadId,
      firstName: mapped.firstName ?? "",
      lastName: mapped.lastName ?? "",
      middleName: mapped.middleName,
      mobile: mapped.mobile ?? "",
      email: mapped.email,
      programmeCode: mapped.programmeCode,
      offeringCode: mapped.offeringCode,
      city,
      campaign:
        mapped.formOrCampaign ||
        String(payload.campaign ?? payload.campaign_name ?? "").trim() ||
        null,
      enquirySummary: enquiry,
      receivedAt: typeof payload.received_at === "string" ? payload.received_at : null,
      originalPayload: payload,
    },
  };
}
