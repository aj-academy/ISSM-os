/**
 * Google Ads Lead Form webhook payload contract (pure; safe for unit tests).
 *
 * Google POSTs JSON with: lead_id, user_column_data[{column_id, column_name,
 * string_value}], google_key (the shared webhook key configured in Google
 * Ads), is_test, form_id, campaign_id, adgroup_id, creative_id, gcl_id,
 * api_version. `google_key` is an authentication secret — it is never used as
 * an identifier and never stored. `lead_id` is the external lead id.
 */

import {
  applyFieldMappings,
  type MappedIntakeFields,
} from "@/lib/admissions/lead-intake-helpers";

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
    submittedAt: asText(payload.lead_submit_time),
    record,
    mapped,
  };
}
