/**
 * Google Ads Lead Form webhook payload contract (pure; safe for unit tests).
 *
 * Google POSTs JSON with: lead_id, user_column_data[{column_id, column_name,
 * string_value}], google_key (the shared webhook key configured in Google
 * Ads), is_test, form_id, campaign_id, adgroup_id, creative_id, gcl_id,
 * optional gbraid/wbraid, api_version. `google_key` is an authentication
 * secret — it is never used as an identifier and never stored. `lead_id` is
 * the external lead id. Attribution ids are never invented.
 */

import {
  applyFieldMappings,
  type MappedIntakeFields,
} from "@/lib/admissions/lead-intake-helpers";
import type { AdmissionIntakeReceiptRef } from "@/types/admissions";

type FieldMapping = { external_field: string; issm_field: string };

/**
 * Standard Google column ids → ISSM fields. Fallback columns come first so
 * the primary column (EMAIL / PHONE_NUMBER) wins when both are present.
 */
export const DEFAULT_GOOGLE_ADS_FIELD_MAPPINGS: FieldMapping[] = [
  { external_field: "work_email", issm_field: "email" },
  { external_field: "work_phone", issm_field: "mobile" },
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "email", issm_field: "email" },
  { external_field: "phone_number", issm_field: "mobile" },
];

const PROGRAMME_QUESTION = /\b(program|programme|programs|programmes|course|courses)\b/i;

export type ParsedGoogleAdsLead =
  | {
      ok: true;
      leadId: string;
      googleKey: string;
      isTest: boolean;
      formId: string | null;
      campaignId: string | null;
      adGroupId: string | null;
      creativeId: string | null;
      gclId: string | null;
      gbraid: string | null;
      wbraid: string | null;
      utmSource: string | null;
      utmMedium: string | null;
      utmCampaign: string | null;
      utmTerm: string | null;
      utmContent: string | null;
      submittedAt: string | null;
      /** column_id (lower-case) and normalized column_name → string_value. */
      record: Record<string, string>;
      mapped: MappedIntakeFields;
    }
  | { ok: false; reason: "MISSING_LEAD_ID" | "MALFORMED_USER_COLUMN_DATA"; googleKey: string; isTest: boolean };

function asText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

export function normalizeGoogleColumnKey(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

export function isGoogleAdsTestLead(payload: Record<string, unknown>) {
  const flag = payload.is_test;
  return flag === true || flag === "true" || flag === 1 || flag === "1";
}

/** Prefer campaign id for form_or_campaign labels; fall back to form id. */
export function resolveGoogleAdsFormOrCampaign(input: {
  campaignId?: string | null;
  formId?: string | null;
  mapped?: string | null;
}): string | null {
  return input.campaignId?.trim() || input.formId?.trim() || input.mapped?.trim() || null;
}

/** Non-PII receipt_ref from a parsed Google lead (never includes google_key). */
export function buildGoogleAdsReceiptRef(
  parsed: Extract<ParsedGoogleAdsLead, { ok: true }>,
): AdmissionIntakeReceiptRef {
  return {
    lead_id: parsed.leadId,
    form_id: parsed.formId,
    campaign_id: parsed.campaignId,
    adgroup_id: parsed.adGroupId,
    creative_id: parsed.creativeId,
    gcl_id: parsed.gclId,
    gbraid: parsed.gbraid,
    wbraid: parsed.wbraid,
    utm_source: parsed.utmSource,
    utm_medium: parsed.utmMedium,
    utm_campaign: parsed.utmCampaign,
    utm_term: parsed.utmTerm,
    utm_content: parsed.utmContent,
  };
}

/** Safe metadata bag for intake (ids/utm only). */
export function googleAdsAttributionMetadata(
  ref: AdmissionIntakeReceiptRef,
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(ref)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
    }
  }
  return out;
}

export function parseGoogleAdsLeadPayload(
  payload: Record<string, unknown>,
  configuredMappings: FieldMapping[] = [],
): ParsedGoogleAdsLead {
  const googleKey = typeof payload.google_key === "string" ? payload.google_key : "";
  const isTest = isGoogleAdsTestLead(payload);
  const leadId = asText(payload.lead_id);
  if (!leadId) return { ok: false, reason: "MISSING_LEAD_ID", googleKey, isTest };

  const columns = payload.user_column_data;
  if (columns !== undefined && !Array.isArray(columns)) {
    return { ok: false, reason: "MALFORMED_USER_COLUMN_DATA", googleKey, isTest };
  }

  const record: Record<string, string> = {};
  let programmeQuestionValue: string | null = null;
  for (const column of (columns as unknown[] | undefined) ?? []) {
    const c = column as { column_id?: unknown; column_name?: unknown; string_value?: unknown } | null;
    if (!c) continue;
    const value = asText(c.string_value);
    if (!value) continue;
    const id = typeof c.column_id === "string" ? normalizeGoogleColumnKey(c.column_id) : "";
    const name = typeof c.column_name === "string" ? normalizeGoogleColumnKey(c.column_name) : "";
    if (id) record[id] = value;
    if (name && !(name in record)) record[name] = value;
    if (
      !programmeQuestionValue &&
      ((typeof c.column_id === "string" && PROGRAMME_QUESTION.test(c.column_id.replace(/_/g, " "))) ||
        (typeof c.column_name === "string" && PROGRAMME_QUESTION.test(c.column_name)))
    ) {
      programmeQuestionValue = value;
    }
  }

  const normalizedConfigured = configuredMappings.map((m) => ({
    external_field: normalizeGoogleColumnKey(m.external_field),
    issm_field: m.issm_field,
  }));
  const mapped = applyFieldMappings(record, [
    ...DEFAULT_GOOGLE_ADS_FIELD_MAPPINGS,
    ...normalizedConfigured,
  ]);
  if (!mapped.programmeCode && programmeQuestionValue) {
    mapped.programmeCode = programmeQuestionValue;
  }

  return {
    ok: true,
    leadId,
    googleKey,
    isTest,
    formId: asText(payload.form_id),
    campaignId: asText(payload.campaign_id),
    adGroupId: asText(payload.adgroup_id),
    creativeId: asText(payload.creative_id),
    gclId: asText(payload.gcl_id),
    gbraid: asText(payload.gbraid),
    wbraid: asText(payload.wbraid),
    utmSource: asText(payload.utm_source) ?? asText(record.utm_source),
    utmMedium: asText(payload.utm_medium) ?? asText(record.utm_medium),
    utmCampaign: asText(payload.utm_campaign) ?? asText(record.utm_campaign),
    utmTerm: asText(payload.utm_term) ?? asText(record.utm_term),
    utmContent: asText(payload.utm_content) ?? asText(record.utm_content),
    submittedAt: asText(payload.lead_submit_time),
    record,
    mapped,
  };
}
