/**
 * HR attendance schema compatibility for code-only deploys.
 * Distinguishes foundation-only DBs from eSSL daily-summary migrations.
 * Never invents vendor API calls. Never applies migrations.
 */

import "server-only";

import { isHrRelationMissing } from "@/server/services/hr/schema";

export type HrAttendanceSchemaCapability = "ABSENT" | "FOUNDATION_ONLY" | "ESSL_DAILY_SUMMARY";

const ESSL_BATCH_COLUMNS = [
  "import_format",
  "preview_metrics",
  "reporting_period_start",
  "reporting_period_end",
] as const;

export function isHrColumnMissing(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code?: string }).code ?? "")
      : "";
  return (
    code === "42703" ||
    code === "PGRST204" ||
    /column .* does not exist/i.test(message) ||
    /Could not find the '.*' column/i.test(message)
  );
}

/** Missing table/relation OR missing required column — do not treat as INTERNAL_ERROR. */
export function isHrSchemaCapabilityMissing(error: unknown) {
  return isHrRelationMissing(error) || isHrColumnMissing(error);
}

export function esslBatchColumnsRequiredMessage() {
  return (
    "HR eSSL daily-summary schema is not applied (missing import_format / preview_metrics / " +
    "reporting period columns or related tables). CSV commit is unavailable until migrations are applied."
  );
}

export type ImportBatchInsertInput = {
  institutionId: string;
  sourceSystem: string;
  importFormat: "RAW_PUNCH" | "DAILY_SUMMARY";
  originalFilename: string | null;
  rowCount: number;
  acceptedCount: number;
  duplicateCount: number;
  unmatchedCount: number;
  invalidCount: number;
  reportingPeriodStart: string | null;
  reportingPeriodEnd: string | null;
  previewMetrics: unknown;
  notes: string;
};

/**
 * Build batch insert payload for the detected schema level.
 * FOUNDATION_ONLY omits eSSL-only metadata columns (does not change punch meaning).
 * DAILY_SUMMARY commits must not use FOUNDATION_ONLY — caller must refuse first.
 */
export function buildImportBatchInsertPayload(
  capability: Exclude<HrAttendanceSchemaCapability, "ABSENT">,
  input: ImportBatchInsertInput,
): Record<string, unknown> {
  const foundation: Record<string, unknown> = {
    institution_id: input.institutionId,
    source_system: input.sourceSystem,
    original_filename: input.originalFilename,
    status: "PREVIEWED",
    row_count: input.rowCount,
    accepted_count: input.acceptedCount,
    duplicate_count: input.duplicateCount,
    unmatched_count: input.unmatchedCount,
    invalid_count: input.invalidCount,
    notes: input.notes,
  };

  if (capability === "FOUNDATION_ONLY") {
    return foundation;
  }

  return {
    ...foundation,
    import_format: input.importFormat,
    reporting_period_start: input.reportingPeriodStart,
    reporting_period_end: input.reportingPeriodEnd,
    preview_metrics: input.previewMetrics,
  };
}

export function attachRawPunchExtractionMethod(
  capability: Exclude<HrAttendanceSchemaCapability, "ABSENT">,
  rows: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  if (capability === "FOUNDATION_ONLY") {
    return rows;
  }
  return rows.map((row) => ({
    ...row,
    extraction_method: "VENDOR_RAW_PUNCH",
  }));
}

/**
 * Probe PostgREST schema cache for foundation vs eSSL daily-summary capability.
 * Read-only selects only (limit 1).
 */
export async function probeHrAttendanceSchemaCapability(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
): Promise<HrAttendanceSchemaCapability> {
  const foundation = await supabase.from("hr_attendance_import_batches").select("id").limit(1);
  if (foundation.error) {
    if (isHrRelationMissing(foundation.error)) return "ABSENT";
    if (isHrColumnMissing(foundation.error)) return "ABSENT";
  }

  const rawEvents = await supabase.from("hr_attendance_raw_events").select("id").limit(1);
  if (rawEvents.error && isHrRelationMissing(rawEvents.error)) return "ABSENT";

  const esslBatch = await supabase
    .from("hr_attendance_import_batches")
    .select(`id, ${ESSL_BATCH_COLUMNS.join(", ")}`)
    .limit(1);
  if (esslBatch.error && isHrColumnMissing(esslBatch.error)) {
    return "FOUNDATION_ONLY";
  }
  if (esslBatch.error && isHrRelationMissing(esslBatch.error)) {
    return "ABSENT";
  }

  const extraction = await supabase
    .from("hr_attendance_raw_events")
    .select("id, extraction_method, daily_summary_id")
    .limit(1);
  if (extraction.error && isHrColumnMissing(extraction.error)) {
    return "FOUNDATION_ONLY";
  }
  if (extraction.error && isHrRelationMissing(extraction.error)) {
    return "ABSENT";
  }

  const sourceRows = await supabase.from("hr_attendance_source_rows").select("id").limit(1);
  if (sourceRows.error && isHrSchemaCapabilityMissing(sourceRows.error)) {
    return "FOUNDATION_ONLY";
  }

  const daily = await supabase.from("hr_attendance_daily_summaries").select("id").limit(1);
  if (daily.error && isHrSchemaCapabilityMissing(daily.error)) {
    return "FOUNDATION_ONLY";
  }

  const vendorMaps = await supabase
    .from("hr_attendance_vendor_company_maps")
    .select("id")
    .limit(1);
  if (vendorMaps.error && isHrSchemaCapabilityMissing(vendorMaps.error)) {
    return "FOUNDATION_ONLY";
  }

  return "ESSL_DAILY_SUMMARY";
}
