/**
 * Pure Meta Lead Ads payload helpers (webhook parsing, Graph field_data
 * flattening, Graph error classification, attribution refs). Safe to import
 * from unit tests. Never invents attribution ids.
 */

import {
  classifyProviderHttpFailure,
  type AdmissionIntakeProviderFailure,
} from "@/lib/admissions/intake-policy";
import type { AdmissionIntakeReceiptRef } from "@/types/admissions";

export type MetaLeadgenReference = {
  leadgenId: string;
  pageId: string | null;
  formId: string | null;
  adId: string | null;
  adsetId: string | null;
  campaignId: string | null;
  createdTime: number | null;
};

/** Graph lead fields used for CRM attribution (ids only; no PII). */
export type MetaGraphLeadAttribution = {
  leadgenId: string | null;
  formId: string | null;
  adId: string | null;
  adsetId: string | null;
  campaignId: string | null;
  createdTime: string | null;
};

export const DEFAULT_META_FIELD_MAPPINGS = [
  { external_field: "full_name", issm_field: "full_name" },
  { external_field: "first_name", issm_field: "first_name" },
  { external_field: "last_name", issm_field: "last_name" },
  { external_field: "phone_number", issm_field: "mobile" },
  { external_field: "email", issm_field: "email" },
];

export const META_GRAPH_VERSION_DEFAULT = "v21.0";

/** Fields requested from Graph lead nodes for intake + attribution. */
export const META_GRAPH_LEAD_FIELDS =
  "field_data,created_time,form_id,ad_id,adset_id,campaign_id";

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
        adsetId: asId(c.value.adset_id),
        campaignId: asId(c.value.campaign_id),
        createdTime: typeof created === "number" && Number.isFinite(created) ? created : null,
      });
    }
  }
  return out;
}

/** Builds a non-PII receipt_ref from a webhook leadgen reference. */
export function buildMetaWebhookReceiptRef(item: MetaLeadgenReference): AdmissionIntakeReceiptRef {
  return {
    leadgen_id: item.leadgenId,
    page_id: item.pageId,
    form_id: item.formId,
    ad_id: item.adId,
    adset_id: item.adsetId,
    campaign_id: item.campaignId,
  };
}

/**
 * Reads attribution ids from a Graph lead JSON body. Missing fields stay null;
 * values are never invented.
 */
export function extractMetaGraphLeadAttribution(
  body: unknown,
  fallbackLeadgenId?: string | null,
): MetaGraphLeadAttribution {
  const lead = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const created = lead.created_time;
  return {
    leadgenId: asId(lead.id) ?? (fallbackLeadgenId?.trim() || null),
    formId: asId(lead.form_id),
    adId: asId(lead.ad_id),
    adsetId: asId(lead.adset_id),
    campaignId: asId(lead.campaign_id),
    createdTime: typeof created === "string" && created.trim() ? created.trim() : null,
  };
}

/** Prefer campaign id for form_or_campaign labels; fall back to form id. */
export function resolveMetaFormOrCampaign(input: {
  campaignId?: string | null;
  formId?: string | null;
  existing?: string | null;
}): string | null {
  return input.campaignId?.trim() || input.formId?.trim() || input.existing?.trim() || null;
}

/** Merge Graph attribution into an existing receipt_ref without inventing ids. */
export function mergeMetaReceiptRef(
  existing: AdmissionIntakeReceiptRef | null | undefined,
  graph: MetaGraphLeadAttribution,
  pageId?: string | null,
): AdmissionIntakeReceiptRef {
  const base: AdmissionIntakeReceiptRef = { ...(existing ?? {}) };
  const put = (key: string, value: string | null | undefined) => {
    if (value && value.trim()) base[key] = value.trim();
  };
  put("leadgen_id", graph.leadgenId);
  put("form_id", graph.formId);
  put("ad_id", graph.adId);
  put("adset_id", graph.adsetId);
  put("campaign_id", graph.campaignId);
  put("page_id", pageId ?? (typeof base.page_id === "string" ? base.page_id : null));
  if (graph.createdTime) base.graph_created_time = graph.createdTime;
  return base;
}

/** Non-PII metadata bag for intake (safe for logs / retry payload mirrors). */
export function metaAttributionMetadata(
  ref: AdmissionIntakeReceiptRef,
): Record<string, string | number | boolean | null> {
  const keys = [
    "leadgen_id",
    "page_id",
    "form_id",
    "ad_id",
    "adset_id",
    "campaign_id",
    "graph_created_time",
  ] as const;
  const out: Record<string, string | number | boolean | null> = {};
  for (const key of keys) {
    const value = ref[key];
    if (value === null || value === undefined) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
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
