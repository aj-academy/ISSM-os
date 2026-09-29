/**
 * Pure Meta Lead Ads payload helpers (webhook parsing, Graph field_data
 * flattening, Graph error classification). Safe to import from unit tests.
 */

import {
  classifyProviderHttpFailure,
  type AdmissionIntakeProviderFailure,
} from "@/lib/admissions/intake-policy";

export type MetaLeadgenReference = {
  leadgenId: string;
  pageId: string | null;
  formId: string | null;
  adId: string | null;
  createdTime: number | null;
};

export const DEFAULT_META_FIELD_MAPPINGS = [
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "phone_number", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
];

export const META_GRAPH_VERSION_DEFAULT = "v21.0";

export function resolveMetaGraphVersion(configured: unknown) {
  return typeof configured === "string" && /^v\d{1,2}\.\d$/.test(configured.trim())
    ? configured.trim()
    : META_GRAPH_VERSION_DEFAULT;
}

function asId(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** Extracts leadgen references from a Meta webhook `entry[].changes[]` payload. */
export function extractMetaLeadgenReferences(payload: unknown): MetaLeadgenReference[] {
  const out: MetaLeadgenReference[] = [];
  if (!payload || typeof payload !== "object") return out;
  const entries = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown } | null)?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const c = change as { field?: unknown; value?: Record<string, unknown> } | null;
      if (!c || c.field !== "leadgen" || !c.value) continue;
      const leadgenId = asId(c.value.leadgen_id);
      if (!leadgenId) continue;
      const created = c.value.created_time;
      out.push({
        leadgenId,
        pageId: asId(c.value.page_id),
        formId: asId(c.value.form_id),
        adId: asId(c.value.ad_id),
        createdTime: typeof created === "number" && Number.isFinite(created) ? created : null,
      });
    }
  }
  return out;
}

/** Flattens Graph `field_data` into a name → first value record. */
export function metaFieldDataToRecord(fieldData: unknown): Record<string, string> | null {
  if (!Array.isArray(fieldData)) return null;
  const raw: Record<string, string> = {};
  for (const field of fieldData) {
    const f = field as { name?: unknown; values?: unknown } | null;
    if (!f || typeof f.name !== "string" || !f.name) continue;
    const values = Array.isArray(f.values) ? f.values : [];
    const first = values[0];
    raw[f.name] = typeof first === "string" ? first : first == null ? "" : String(first);
  }
  return raw;
}

const META_RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80014]);
const META_AUTH_CODES = new Set([10, 102, 190]);
const META_TRANSIENT_CODES = new Set([1, 2]);

/**
 * Classifies a non-OK Graph response. Uses the Graph error code when present
 * and falls back to HTTP status. Never includes response text (may echo data).
 */
export function classifyMetaGraphFailure(status: number, body: unknown): AdmissionIntakeProviderFailure {
  const error = (body as { error?: { code?: unknown; is_transient?: unknown } } | null)?.error;
  const code = typeof error?.code === "number" ? error.code : null;
  if (code !== null) {
    if (META_RATE_LIMIT_CODES.has(code)) {
      return { result: "RATE_LIMITED", category: "RATE_LIMITED", reason: `META_GRAPH_CODE_${code}` };
    }
    if (META_AUTH_CODES.has(code) || (code >= 200 && code <= 299)) {
      return { result: "AUTH_ERROR", category: "AUTH_ERROR", reason: `META_GRAPH_CODE_${code}` };
    }
    if (META_TRANSIENT_CODES.has(code) || error?.is_transient === true) {
      return { result: "PROVIDER_ERROR", category: "PROVIDER_ERROR", reason: `META_GRAPH_CODE_${code}` };
    }
    if (status < 500 && status !== 429 && status !== 408) {
      return {
        result: "PERMANENT_FAILURE",
        category: "PERMANENT_FAILURE",
        reason: `META_GRAPH_CODE_${code}`,
      };
    }
  }
  return classifyProviderHttpFailure(status, code !== null ? `META_GRAPH_CODE_${code}` : undefined);
}
