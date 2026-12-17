import { formatDisplayDate, formatDisplayDateTime } from "@/lib/datetime/display-format";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import { admissionLeadSourceLabel } from "@/types/admissions";

export type LeadDeskImportBatchOption = {
  /** Unique admission_lead_import_batches.id (UUID). */
  value: string;
  /** Disambiguated display label derived from source_filename. */
  label: string;
  /** Raw trimmed source_filename from the import batch. */
  filename: string;
  /** Batch upload timestamp (ISO). */
  uploadedAt: string;
};

export type RawLeadImportBatchRow = {
  id: string;
  source_filename: string | null | undefined;
  uploaded_at: string;
};

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizeLabelKey(value: string): string {
  return normalizeWhitespace(value).toLowerCase();
}

function normalizeCodeKey(value: string): string {
  return normalizeWhitespace(value).toUpperCase();
}

/**
 * Formats an unknown/raw source code (e.g. "PARTNER_X" or "new_portal")
 * into a clean human-readable label when no catalogue row exists yet.
 */
function fallbackLabelForObservedSource(rawCode: string): string {
  const known = admissionLeadSourceLabel(rawCode);
  if (known && known !== "—" && known !== rawCode) {
    return normalizeWhitespace(known);
  }
  const cleaned = normalizeWhitespace(rawCode);
  if (!cleaned) return "";
  if (/^[A-Z0-9_-]+$/.test(cleaned)) {
    return cleaned
      .replace(/[_-]+/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return cleaned;
}

/**
 * Builds the automatic, deduplicated Lead Source filter option list.
 *
 * - Includes all configured institution sources (both active and historical inactive).
 * - Automatically includes any observed lead source codes (e.g. legacy or newly
 *   ingested sources without a catalogue row yet) so new sources appear without
 *   code changes or manual configuration.
 * - Prevents duplicate options caused by extra spaces or inconsistent capitalization,
 *   while preserving distinct configured sources.
 */
export function buildLeadDeskSourceFilterOptions(input: {
  catalogueSources: readonly AdmissionLeadSourceOption[];
  observedLeadSources?: readonly (string | null | undefined)[];
}): AdmissionLeadSourceOption[] {
  const byCode = new Map<string, AdmissionLeadSourceOption>();
  const configuredLabelKeys = new Set<string>();

  // 1. Add configured institution sources (prefer active rows if a duplicate code exists).
  const sortedCatalogue = [...input.catalogueSources].sort((a, b) => {
    if (a.is_active !== b.is_active) return a.is_active ? -1 : 1;
    return normalizeWhitespace(a.name).localeCompare(normalizeWhitespace(b.name), undefined, {
      sensitivity: "base",
    });
  });

  for (const row of sortedCatalogue) {
    const code = normalizeCodeKey(row.code ?? "");
    const name = normalizeWhitespace(row.name ?? "");
    if (!code || !name) continue;
    if (byCode.has(code)) continue;
    const option: AdmissionLeadSourceOption = {
      id: row.id,
      code,
      name,
      category: row.category || "OTHER",
      is_active: Boolean(row.is_active),
    };
    byCode.set(code, option);
    configuredLabelKeys.add(normalizeLabelKey(name));
  }

  // 2. Automatically append any observed source values from leads not yet in the catalogue.
  for (const raw of input.observedLeadSources ?? []) {
    if (typeof raw !== "string") continue;
    const code = normalizeCodeKey(raw);
    if (!code || code === "ALL" || code === "NONE") continue;
    if (byCode.has(code)) continue;

    const label = fallbackLabelForObservedSource(raw);
    if (!label) continue;
    const labelKey = normalizeLabelKey(label);
    // Avoid duplicating a configured source whose label matches case/whitespace-insensitively.
    if (configuredLabelKeys.has(labelKey)) continue;

    byCode.set(code, {
      id: `observed:${code}`,
      code,
      name: label,
      category: "OTHER",
      is_active: true,
    });
    configuredLabelKeys.add(labelKey);
  }

  return Array.from(byCode.values()).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

/**
 * Formats bulk import batches into searchable dropdown options keyed by unique batch ID.
 *
 * - Skips rows with missing/blank source_filename (never fabricates historical names).
 * - Disambiguates identical import names with their upload date (or date+time if same day).
 */
export function formatLeadImportBatchOptions(
  batches: readonly RawLeadImportBatchRow[],
  timeZone?: string | null,
): LeadDeskImportBatchOption[] {
  const valid = batches
    .map((batch) => ({
      id: batch.id,
      filename: normalizeWhitespace(batch.source_filename ?? ""),
      uploadedAt: batch.uploaded_at,
    }))
    .filter((batch) => Boolean(batch.id) && Boolean(batch.filename));

  const nameCounts = new Map<string, number>();
  for (const batch of valid) {
    const key = batch.filename.toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }

  const formatOpts = timeZone ? { timeZone } : undefined;

  // Track (filename + formatted date) collisions so same-day identical names include HH:mm.
  const dateLabelCounts = new Map<string, number>();
  for (const batch of valid) {
    const key = batch.filename.toLowerCase();
    if ((nameCounts.get(key) ?? 0) > 1) {
      const dateStr = formatDisplayDate(batch.uploadedAt, formatOpts);
      const pairKey = `${key}|${dateStr}`;
      dateLabelCounts.set(pairKey, (dateLabelCounts.get(pairKey) ?? 0) + 1);
    }
  }

  return valid.map((batch) => {
    const key = batch.filename.toLowerCase();
    let label = batch.filename;
    if ((nameCounts.get(key) ?? 0) > 1) {
      const dateStr = formatDisplayDate(batch.uploadedAt, formatOpts);
      const pairKey = `${key}|${dateStr}`;
      const suffix =
        (dateLabelCounts.get(pairKey) ?? 0) > 1
          ? formatDisplayDateTime(batch.uploadedAt, formatOpts)
          : dateStr;
      if (suffix && suffix !== "—") {
        label = `${batch.filename} (${suffix})`;
      }
    }
    return {
      value: batch.id,
      label,
      filename: batch.filename,
      uploadedAt: batch.uploadedAt,
    };
  });
}
