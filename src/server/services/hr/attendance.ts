import "server-only";

import { toCsv } from "@/lib/imports/csv";
import {
  applyExistingHashDuplicates,
  buildAttendanceRawEventInserts,
  formatPunchInKolkata,
  previewAttendanceImport,
  summarizeAttendanceImportPreview,
  type HrAttendanceImportPreview,
  type HrAttendanceImportSummary,
  type HrAttendanceSourceSystem,
} from "@/lib/hr/attendance-import";
import {
  applyExistingDailySummaryHashDuplicates,
  buildDailySummaryInserts,
  buildExtractedPunchInserts,
  buildSourceRowInserts,
  detectAttendanceImportFormat,
  previewDailySummaryImport,
  summarizeDailySummaryImportPreview,
  type HrDailySummaryImportPreview,
  type VendorCompanyMapLookup,
} from "@/lib/hr/essl-daily-summary-import";
import {
  buildAttendanceDayRows,
  filterAttendanceDayRows,
  paginateRows,
  type HrAttendanceDayRow,
  type HrAttendanceEventInput,
} from "@/lib/hr/attendance-dashboard";
import { AppError } from "@/lib/errors/app-error";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listBiometricCodeMap } from "@/server/services/hr/employees";
import {
  attachRawPunchExtractionMethod,
  buildImportBatchInsertPayload,
  esslBatchColumnsRequiredMessage,
  hrFoundationSchemaRequiredMessage,
  isHrSchemaCapabilityMissing,
  probeHrAttendanceSchemaCapability,
} from "@/server/services/hr/attendance-schema-compat";
import { isHrRelationMissing } from "@/server/services/hr/schema";

const MAX_CSV_BYTES = 2_000_000;
const MAX_EVENTS_FOR_DASHBOARD = 5_000;

export type HrAttendancePreviewResult = {
  status: "READY" | "SCHEMA_NOT_APPLIED" | "ERROR";
  message?: string;
  summary: HrAttendanceImportSummary;
  preview: HrAttendanceImportPreview | null;
  dailyPreview?: HrDailySummaryImportPreview | null;
  filename: string | null;
};

export type HrAttendanceCommitResult = {
  status: "COMMITTED" | "SCHEMA_NOT_APPLIED" | "ERROR" | "NOTHING_TO_IMPORT";
  message: string;
  batchId?: string;
  insertedCount?: number;
  summary?: HrAttendanceImportSummary;
};

export type HrAttendanceDashboardResult = {
  status: "READY" | "SCHEMA_NOT_APPLIED" | "ERROR";
  message?: string;
  rows: HrAttendanceDayRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  departments: string[];
  campuses: string[];
};

export type HrPunchHistoryItem = {
  id: string;
  punchedAt: string;
  punchedAtRaw: string;
  punchLabel: string;
  sourceSystem: string;
  deviceCode: string | null;
  punchDirection: string | null;
  ingestedAt: string;
};

function assertCsvPayload(csvText: string, filename: string | null) {
  if (!csvText || !csvText.trim()) {
    throw new AppError("VALIDATION_ERROR", "CSV content is empty.");
  }
  if (Buffer.byteLength(csvText, "utf8") > MAX_CSV_BYTES) {
    throw new AppError("VALIDATION_ERROR", "CSV file exceeds the 2MB limit.");
  }
  const lower = (filename ?? "upload.csv").toLowerCase();
  if (!lower.endsWith(".csv") && !lower.endsWith(".txt")) {
    throw new AppError("VALIDATION_ERROR", "Only CSV/TXT attendance files are accepted.");
  }
}

function resolveSourceSystem(filename: string | null): HrAttendanceSourceSystem {
  const lower = (filename ?? "").toLowerCase();
  if (lower.includes("synthetic")) return "SYNTHETIC_TEST";
  return "ESSL_CSV";
}

async function loadExistingHashesForPreview(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  table: "hr_attendance_raw_events" | "hr_attendance_daily_summaries",
  institutionId: string,
  hashes: string[],
) {
  const existing = new Set<string>();
  const unique = [...new Set(hashes.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const { data, error } = await supabase
      .from(table)
      .select("content_hash")
      .eq("institution_id", institutionId)
      .in("content_hash", chunk);
    if (error) {
      if (isHrRelationMissing(error)) return { existing, missing: true as const };
      throw new AppError("INTERNAL_ERROR", "Unable to check existing attendance hashes.");
    }
    for (const row of data ?? []) {
      existing.add(String(row.content_hash));
    }
  }
  return { existing, missing: false as const };
}

export type HrVendorCompanyMapItem = {
  id: string | null;
  vendorCompanyLabel: string;
  campusId: string | null;
  campusName: string | null;
  mappingStatus: "UNREVIEWED" | "APPROVED" | "REJECTED" | "MISSING";
  notes: string | null;
};

async function loadVendorCompanyMaps(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  institutionId: string,
): Promise<{ maps: VendorCompanyMapLookup; missing: boolean }> {
  const maps: VendorCompanyMapLookup = new Map();
  const { data, error } = await supabase
    .from("hr_attendance_vendor_company_maps")
    .select("vendor_company_label, campus_id, mapping_status")
    .eq("institution_id", institutionId);
  if (error) {
    if (isHrRelationMissing(error)) return { maps, missing: true };
    throw new AppError("INTERNAL_ERROR", "Unable to load vendor company maps.");
  }
  for (const row of data ?? []) {
    maps.set(String(row.vendor_company_label).trim().toLowerCase(), {
      campusId: row.campus_id ? String(row.campus_id) : null,
      mappingStatus: row.mapping_status as "UNREVIEWED" | "APPROVED" | "REJECTED",
    });
  }
  return { maps, missing: false };
}

export async function listHrVendorCompanyMaps(): Promise<{
  status: "READY" | "SCHEMA_NOT_APPLIED" | "ERROR";
  items: HrVendorCompanyMapItem[];
  campuses: { id: string; name: string }[];
  message?: string;
}> {
  const session = await requireGlobalSuperAdmin();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "Institution context is required for HR.");
  }
  const supabase = await createAuthenticatedServerClient();
  const [mapsResult, campusesResult] = await Promise.all([
    supabase
      .from("hr_attendance_vendor_company_maps")
      .select("id, vendor_company_label, campus_id, mapping_status, notes")
      .eq("institution_id", institutionId)
      .order("vendor_company_label"),
    supabase
      .from("campuses")
      .select("id, name")
      .eq("institution_id", institutionId)
      .order("name"),
  ]);
  if (mapsResult.error) {
    if (isHrRelationMissing(mapsResult.error)) {
      return {
        status: "SCHEMA_NOT_APPLIED",
        items: [],
        campuses: [],
        message: "HR daily-summary schema is not applied.",
      };
    }
    return { status: "ERROR", items: [], campuses: [], message: mapsResult.error.message };
  }
  const campusName = new Map(
    (campusesResult.data ?? []).map((row) => [row.id, row.name]),
  );
  return {
    status: "READY",
    campuses: (campusesResult.data ?? []).map((row) => ({ id: row.id, name: row.name })),
    items: (mapsResult.data ?? []).map((row) => ({
      id: row.id,
      vendorCompanyLabel: row.vendor_company_label,
      campusId: row.campus_id,
      campusName: row.campus_id ? campusName.get(row.campus_id) ?? null : null,
      mappingStatus: row.mapping_status,
      notes: row.notes,
    })),
  };
}

export async function approveHrVendorCompanyMap(input: {
  vendorCompanyLabel: string;
  campusId: string;
  confirm: boolean;
  notes?: string | null;
}): Promise<{
  status: "SAVED" | "SCHEMA_NOT_APPLIED" | "ERROR";
  message: string;
  item?: HrVendorCompanyMapItem;
}> {
  const session = await requireGlobalSuperAdmin();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "Institution context is required for HR.");
  }
  if (!input.confirm) {
    throw new AppError("VALIDATION_ERROR", "Explicit confirmation is required before saving company maps.");
  }
  const label = input.vendorCompanyLabel.trim();
  const campusId = input.campusId.trim();
  if (!label || !campusId) {
    throw new AppError("VALIDATION_ERROR", "Company label and campus are required.");
  }
  // Never auto-map Default or fuzzy names — campus must be explicitly chosen.
  const supabase = await createAuthenticatedServerClient();
  const campus = await supabase
    .from("campuses")
    .select("id, name")
    .eq("institution_id", institutionId)
    .eq("id", campusId)
    .maybeSingle();
  if (campus.error || !campus.data) {
    throw new AppError("VALIDATION_ERROR", "Selected campus was not found for this institution.");
  }

  const { data, error } = await supabase
    .from("hr_attendance_vendor_company_maps")
    .upsert(
      {
        institution_id: institutionId,
        vendor_company_label: label,
        campus_id: campusId,
        mapping_status: "APPROVED",
        notes: input.notes?.trim() || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "institution_id,vendor_company_label" },
    )
    .select("id, vendor_company_label, campus_id, mapping_status, notes")
    .single();

  if (error || !data) {
    if (isHrRelationMissing(error)) {
      return {
        status: "SCHEMA_NOT_APPLIED",
        message: "HR daily-summary schema is not applied.",
      };
    }
    throw new AppError("INTERNAL_ERROR", "Unable to save vendor company map.");
  }

  await supabase.from("hr_audit_events").insert({
    institution_id: institutionId,
    actor_user_id: session.user.id,
    action: "HR_VENDOR_COMPANY_MAP_APPROVED",
    entity_type: "hr_attendance_vendor_company_maps",
    entity_id: data.id,
    summary: `Approved vendor company map '${label}' → campus '${campus.data.name}'.`,
    metadata: {
      vendorCompanyLabel: label,
      campusId,
      campusName: campus.data.name,
    },
  });

  return {
    status: "SAVED",
    message: `Approved mapping for '${label}' to campus '${campus.data.name}'. Re-run CSV preview to refresh import readiness.`,
    item: {
      id: data.id,
      vendorCompanyLabel: data.vendor_company_label,
      campusId: data.campus_id,
      campusName: campus.data.name,
      mappingStatus: data.mapping_status,
      notes: data.notes,
    },
  };
}

function dailyPreviewAsPunchPreview(
  daily: HrDailySummaryImportPreview,
): HrAttendanceImportPreview {
  return {
    format: "DAILY_SUMMARY",
    sourceSystem: daily.sourceSystem,
    rows: daily.punchRows,
    acceptedCount: daily.punchRows.filter((row) => row.validationState === "ACCEPTED").length,
    duplicateCount: daily.punchRows.filter((row) => row.validationState === "DUPLICATE").length,
    unmatchedCount: daily.punchRows.filter((row) => row.validationState === "UNMATCHED").length,
    invalidCount: daily.punchRows.filter((row) => row.validationState === "INVALID").length,
  };
}

export async function previewHrAttendanceCsv(input: {
  csvText: string;
  filename?: string | null;
}): Promise<HrAttendancePreviewResult> {
  const session = await requireGlobalSuperAdmin();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "Institution context is required for HR.");
  }
  assertCsvPayload(input.csvText, input.filename ?? null);

  const supabase = await createAuthenticatedServerClient();
  const codeMap = await listBiometricCodeMap();
  const sourceSystem = resolveSourceSystem(input.filename ?? null);
  const format = detectAttendanceImportFormat(input.csvText);

  if (format === "DAILY_SUMMARY") {
    const companyLookup = await loadVendorCompanyMaps(supabase, institutionId);
    let dailyPreview = previewDailySummaryImport({
      sourceSystem,
      csvText: input.csvText,
      employeeCodeToId: codeMap,
      companyMaps: companyLookup.maps,
    });
    const summaryHashes = dailyPreview.rows.map((row) => row.summaryContentHash).filter(Boolean);
    const punchHashes = dailyPreview.punchRows.map((row) => row.contentHash).filter(Boolean);
    const summaryHashLookup = await loadExistingHashesForPreview(
      supabase,
      "hr_attendance_daily_summaries",
      institutionId,
      summaryHashes,
    );
    if (summaryHashLookup.missing || companyLookup.missing) {
      const summary = summarizeDailySummaryImportPreview(dailyPreview);
      return {
        status: "SCHEMA_NOT_APPLIED",
        message:
          "HR daily-summary schema migration is prepared but not applied. CSV preview ran in memory only; commit is unavailable.",
        summary,
        preview: dailyPreviewAsPunchPreview(dailyPreview),
        dailyPreview,
        filename: input.filename ?? null,
      };
    }
    dailyPreview = applyExistingDailySummaryHashDuplicates(
      dailyPreview,
      summaryHashLookup.existing,
    );
    const punchHashLookup = await loadExistingHashesForPreview(
      supabase,
      "hr_attendance_raw_events",
      institutionId,
      punchHashes,
    );
    if (!punchHashLookup.missing && punchHashLookup.existing.size > 0) {
      dailyPreview = {
        ...dailyPreview,
        punchRows: dailyPreview.punchRows.map((row) => {
          if (row.validationState !== "ACCEPTED" || !row.contentHash) return row;
          if (!punchHashLookup.existing.has(row.contentHash)) return row;
          return {
            ...row,
            validationState: "DUPLICATE" as const,
            validationMessage: "Duplicate of an existing stored punch",
          };
        }),
      };
      dailyPreview = {
        ...dailyPreview,
        extractablePunchCount: dailyPreview.punchRows.filter(
          (row) => row.validationState === "ACCEPTED",
        ).length,
      };
    }
    return {
      status: "READY",
      summary: summarizeDailySummaryImportPreview(dailyPreview),
      preview: dailyPreviewAsPunchPreview(dailyPreview),
      dailyPreview,
      filename: input.filename ?? null,
    };
  }

  let preview = previewAttendanceImport({
    sourceSystem,
    csvText: input.csvText,
    employeeCodeToId: codeMap,
  });

  const hashes = preview.rows.map((row) => row.contentHash).filter(Boolean);
  const hashLookup = await loadExistingHashesForPreview(
    supabase,
    "hr_attendance_raw_events",
    institutionId,
    hashes,
  );
  if (hashLookup.missing) {
    return {
      status: "SCHEMA_NOT_APPLIED",
      message:
        "HR schema migration is prepared but not applied. CSV preview ran in memory only; commit is unavailable.",
      summary: summarizeAttendanceImportPreview(preview),
      preview,
      dailyPreview: null,
      filename: input.filename ?? null,
    };
  }
  preview = applyExistingHashDuplicates(preview, hashLookup.existing);
  return {
    status: "READY",
    summary: summarizeAttendanceImportPreview(preview),
    preview,
    dailyPreview: null,
    filename: input.filename ?? null,
  };
}

export async function commitHrAttendanceCsv(input: {
  csvText: string;
  filename?: string | null;
  confirm: boolean;
}): Promise<HrAttendanceCommitResult> {
  const session = await requireGlobalSuperAdmin();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "Institution context is required for HR.");
  }
  if (!input.confirm) {
    throw new AppError("VALIDATION_ERROR", "Explicit confirmation is required before import.");
  }
  assertCsvPayload(input.csvText, input.filename ?? null);

  const previewResult = await previewHrAttendanceCsv({
    csvText: input.csvText,
    filename: input.filename,
  });
  if (previewResult.status === "SCHEMA_NOT_APPLIED") {
    return {
      status: "SCHEMA_NOT_APPLIED",
      message: previewResult.message ?? hrFoundationSchemaRequiredMessage(),
      summary: previewResult.summary,
    };
  }
  if (previewResult.status !== "READY" || !previewResult.preview) {
    return {
      status: "ERROR",
      message: previewResult.message ?? "Attendance preview failed.",
      summary: previewResult.summary,
    };
  }

  const preview = previewResult.preview;
  const summary = previewResult.summary;
  const dailyPreview = previewResult.dailyPreview ?? null;
  if (summary.importableRecords < 1) {
    return {
      status: "NOTHING_TO_IMPORT",
      message: "No importable records after validation, mapping, and duplicate checks.",
      summary,
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const importFormat = summary.format ?? (dailyPreview ? "DAILY_SUMMARY" : "RAW_PUNCH");
  const schemaCapability = await probeHrAttendanceSchemaCapability(supabase);

  if (schemaCapability === "ABSENT") {
    return {
      status: "SCHEMA_NOT_APPLIED",
      message: hrFoundationSchemaRequiredMessage(),
      summary,
    };
  }

  // Daily-summary meaning depends on eSSL tables/columns — never invent a foundation-only path.
  if (importFormat === "DAILY_SUMMARY" && schemaCapability !== "ESSL_DAILY_SUMMARY") {
    return {
      status: "SCHEMA_NOT_APPLIED",
      message: esslBatchColumnsRequiredMessage(),
      summary,
    };
  }

  const batchPayload = buildImportBatchInsertPayload(schemaCapability, {
    institutionId,
    sourceSystem: preview?.sourceSystem ?? dailyPreview?.sourceSystem ?? "ESSL_CSV",
    importFormat,
    originalFilename: input.filename ?? null,
    rowCount: summary.totalRecords,
    acceptedCount: summary.importableRecords,
    duplicateCount: summary.duplicateRecords,
    unmatchedCount: summary.unmatchedEmployeeCodes,
    invalidCount: preview?.invalidCount ?? dailyPreview?.invalidCount ?? 0,
    reportingPeriodStart: summary.dateRange?.from ?? dailyPreview?.reportingPeriod?.from ?? null,
    reportingPeriodEnd: summary.dateRange?.to ?? dailyPreview?.reportingPeriod?.to ?? null,
    previewMetrics: summary,
    notes:
      importFormat === "DAILY_SUMMARY"
        ? "GSA eSSL daily-summary CSV import (vendor status preserved; not payroll-authoritative)"
        : "GSA CSV attendance import",
  });

  const { data: batch, error: batchError } = await supabase
    .from("hr_attendance_import_batches")
    .insert(batchPayload)
    .select("id")
    .single();

  if (batchError || !batch) {
    if (isHrSchemaCapabilityMissing(batchError)) {
      return {
        status: "SCHEMA_NOT_APPLIED",
        message: isHrRelationMissing(batchError)
          ? hrFoundationSchemaRequiredMessage()
          : esslBatchColumnsRequiredMessage(),
        summary,
      };
    }
    throw new AppError("INTERNAL_ERROR", "Unable to create attendance import batch.");
  }

  const batchId = String(batch.id);

  async function abandonBatch(reason: string) {
    await supabase
      .from("hr_attendance_import_batches")
      .update({
        status: "FAILED",
        notes: reason.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .eq("id", batchId)
      .eq("institution_id", institutionId);
  }

  let insertedCount = 0;

  if (importFormat === "DAILY_SUMMARY" && dailyPreview) {
    const sourceInserts = buildSourceRowInserts({
      institutionId,
      importBatchId: batch.id,
      rows: dailyPreview.rows,
    });
    const sourceRowIdByHash = new Map<string, string>();
    for (let i = 0; i < sourceInserts.length; i += 100) {
      const chunk = sourceInserts.slice(i, i + 100);
      const { data, error } = await supabase
        .from("hr_attendance_source_rows")
        .upsert(chunk, {
          onConflict: "institution_id,content_hash",
          ignoreDuplicates: false,
        })
        .select("id, content_hash");
      if (error) {
        if (isHrSchemaCapabilityMissing(error)) {
          await abandonBatch(esslBatchColumnsRequiredMessage());
          return {
            status: "SCHEMA_NOT_APPLIED",
            message: esslBatchColumnsRequiredMessage(),
            summary,
          };
        }
        // Idempotent fallback: select existing hashes then insert missing.
        for (const row of chunk) {
          const existing = await supabase
            .from("hr_attendance_source_rows")
            .select("id, content_hash")
            .eq("institution_id", institutionId)
            .eq("content_hash", row.content_hash)
            .maybeSingle();
          if (existing.data?.id) {
            sourceRowIdByHash.set(String(existing.data.content_hash), String(existing.data.id));
            continue;
          }
          const single = await supabase
            .from("hr_attendance_source_rows")
            .insert(row)
            .select("id, content_hash")
            .single();
          if (single.error) {
            if (String(single.error.code) === "23505") continue;
            if (isHrSchemaCapabilityMissing(single.error)) {
              await abandonBatch(esslBatchColumnsRequiredMessage());
              return {
                status: "SCHEMA_NOT_APPLIED",
                message: esslBatchColumnsRequiredMessage(),
                summary,
              };
            }
            throw new AppError("INTERNAL_ERROR", "Unable to persist attendance source rows.");
          }
          sourceRowIdByHash.set(String(single.data.content_hash), String(single.data.id));
        }
        continue;
      }
      for (const row of data ?? []) {
        sourceRowIdByHash.set(String(row.content_hash), String(row.id));
      }
    }

    const summaryInserts = buildDailySummaryInserts({
      institutionId,
      importBatchId: batch.id,
      rows: dailyPreview.rows,
      sourceRowIdByHash,
      reportingPeriod: dailyPreview.reportingPeriod,
    });
    const summaryIdByHash = new Map<string, string>();
    for (let i = 0; i < summaryInserts.length; i += 100) {
      const chunk = summaryInserts.slice(i, i + 100);
      const { data, error } = await supabase
        .from("hr_attendance_daily_summaries")
        .upsert(chunk, {
          onConflict: "institution_id,content_hash",
          ignoreDuplicates: false,
        })
        .select("id, content_hash");
      if (error) {
        for (const row of chunk) {
          const existing = await supabase
            .from("hr_attendance_daily_summaries")
            .select("id, content_hash")
            .eq("institution_id", institutionId)
            .eq("content_hash", row.content_hash)
            .maybeSingle();
          if (existing.data?.id) {
            summaryIdByHash.set(String(existing.data.content_hash), String(existing.data.id));
            continue;
          }
          const single = await supabase
            .from("hr_attendance_daily_summaries")
            .insert(row)
            .select("id, content_hash")
            .single();
          if (single.error) {
            if (String(single.error.code) === "23505") continue;
            if (isHrSchemaCapabilityMissing(single.error)) {
              await abandonBatch(esslBatchColumnsRequiredMessage());
              return {
                status: "SCHEMA_NOT_APPLIED",
                message: esslBatchColumnsRequiredMessage(),
                summary,
              };
            }
            throw new AppError("INTERNAL_ERROR", "Unable to persist daily attendance summaries.");
          }
          summaryIdByHash.set(String(single.data.content_hash), String(single.data.id));
          insertedCount += 1;
        }
        continue;
      }
      for (const row of data ?? []) {
        summaryIdByHash.set(String(row.content_hash), String(row.id));
        insertedCount += 1;
      }
    }

    const punchInserts = buildExtractedPunchInserts({
      institutionId,
      importBatchId: batch.id,
      sourceSystem: dailyPreview.sourceSystem,
      rows: dailyPreview.rows,
      summaryIdByHash,
    });
    let punchInserted = 0;
    for (let i = 0; i < punchInserts.length; i += 200) {
      const chunk = punchInserts.slice(i, i + 200);
      const { data, error } = await supabase
        .from("hr_attendance_raw_events")
        .upsert(chunk, {
          onConflict: "institution_id,content_hash",
          ignoreDuplicates: true,
        })
        .select("id");
      if (error) {
        if (String(error.code) === "23505" || /duplicate|unique/i.test(error.message)) {
          for (const row of chunk) {
            const single = await supabase.from("hr_attendance_raw_events").insert(row).select("id");
            if (!single.error) punchInserted += single.data?.length ?? 0;
            else if (
              String(single.error.code) !== "23505" &&
              !/duplicate|unique/i.test(single.error.message)
            ) {
              throw new AppError("INTERNAL_ERROR", "Unable to persist extracted punch events.");
            }
          }
          continue;
        }
        throw new AppError("INTERNAL_ERROR", "Unable to persist extracted punch events.");
      }
      punchInserted += data?.length ?? 0;
    }

    const committedAt = new Date().toISOString();
    await supabase
      .from("hr_attendance_import_batches")
      .update({
        status: "COMMITTED",
        accepted_count: insertedCount,
        committed_by: session.user.id,
        committed_at: committedAt,
        updated_at: committedAt,
        preview_metrics: {
          ...summary,
          insertedDailySummaries: insertedCount,
          insertedExtractedPunches: punchInserted,
        },
      })
      .eq("id", batch.id)
      .eq("institution_id", institutionId);

    await supabase.from("hr_audit_events").insert({
      institution_id: institutionId,
      actor_user_id: session.user.id,
      action: "HR_ATTENDANCE_DAILY_SUMMARY_CSV_IMPORT_COMMITTED",
      entity_type: "hr_attendance_import_batches",
      entity_id: batch.id,
      summary: `Committed eSSL daily-summary CSV (${insertedCount} summary row(s), ${punchInserted} verified punch(es)). Vendor status is not payroll-authoritative.`,
      metadata: {
        filename: input.filename ?? null,
        summary,
        insertedCount,
        punchInserted,
        sourceSystem: dailyPreview.sourceSystem,
        importFormat,
      },
    });

    return {
      status: "COMMITTED",
      message: `Imported ${insertedCount} daily summary row(s) and ${punchInserted} verified punch(es). Absent/WeeklyOff were not converted to punches. Duplicates skipped. Vendor status is preserved for review only — not used for payroll.`,
      batchId: batch.id,
      insertedCount,
      summary,
    };
  }

  if (!preview) {
    return {
      status: "ERROR",
      message: "Attendance preview missing for raw-punch commit.",
      summary,
    };
  }

  const inserts = attachRawPunchExtractionMethod(
    schemaCapability,
    buildAttendanceRawEventInserts({
      institutionId,
      importBatchId: batch.id,
      sourceSystem: preview.sourceSystem,
      rows: preview.rows,
    }) as Array<Record<string, unknown>>,
  );

  for (let i = 0; i < inserts.length; i += 200) {
    const chunk = inserts.slice(i, i + 200);
    const { data, error } = await supabase
      .from("hr_attendance_raw_events")
      .upsert(chunk, {
        onConflict: "institution_id,content_hash",
        ignoreDuplicates: true,
      })
      .select("id");
    if (error) {
      if (isHrSchemaCapabilityMissing(error)) {
        await abandonBatch(
          "HR attendance raw-event schema is incompatible with this deployment path.",
        );
        return {
          status: "SCHEMA_NOT_APPLIED",
          message: hrFoundationSchemaRequiredMessage(),
          summary,
        };
      }
      // Fallback: insert one-by-one skipping unique conflicts for idempotency.
      if (String(error.code) === "23505" || /duplicate|unique/i.test(error.message)) {
        for (const row of chunk) {
          const single = await supabase.from("hr_attendance_raw_events").insert(row).select("id");
          if (!single.error) insertedCount += single.data?.length ?? 0;
          else if (isHrSchemaCapabilityMissing(single.error)) {
            await abandonBatch(
              "HR attendance raw-event schema is incompatible with this deployment path.",
            );
            return {
              status: "SCHEMA_NOT_APPLIED",
              message: hrFoundationSchemaRequiredMessage(),
              summary,
            };
          } else if (
            String(single.error.code) !== "23505" &&
            !/duplicate|unique/i.test(single.error.message)
          ) {
            throw new AppError("INTERNAL_ERROR", "Unable to persist attendance events.");
          }
        }
        continue;
      }
      throw new AppError("INTERNAL_ERROR", "Unable to persist attendance events.");
    }
    insertedCount += data?.length ?? 0;
  }

  const committedAt = new Date().toISOString();
  await supabase
    .from("hr_attendance_import_batches")
    .update({
      status: "COMMITTED",
      accepted_count: insertedCount,
      committed_by: session.user.id,
      committed_at: committedAt,
      updated_at: committedAt,
    })
    .eq("id", batch.id)
    .eq("institution_id", institutionId);

  await supabase.from("hr_audit_events").insert({
    institution_id: institutionId,
    actor_user_id: session.user.id,
    action: "HR_ATTENDANCE_CSV_IMPORT_COMMITTED",
    entity_type: "hr_attendance_import_batches",
    entity_id: batch.id,
    summary: `Committed CSV attendance import (${insertedCount} punch(es) stored).`,
    metadata: {
      filename: input.filename ?? null,
      summary,
      insertedCount,
      sourceSystem: preview.sourceSystem,
      importFormat: "RAW_PUNCH",
    },
  });

  return {
    status: "COMMITTED",
    message: `Imported ${insertedCount} punch record(s). Duplicates were skipped. Original punches were not overwritten.`,
    batchId: batch.id,
    insertedCount,
    summary,
  };
}

export async function listHrAttendanceDashboard(input?: {
  q?: string;
  department?: string;
  campus?: string;
  employeeId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}): Promise<HrAttendanceDashboardResult> {
  const session = await requireGlobalSuperAdmin();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "Institution context is required for HR.");
  }
  const supabase = await createAuthenticatedServerClient();

  let query = supabase
    .from("hr_attendance_raw_events")
    .select(
      "id, hr_employee_id, vendor_employee_code, punched_at, punched_at_raw, source_system, ingested_at",
    )
    .eq("institution_id", institutionId)
    .eq("validation_state", "ACCEPTED")
    .order("punched_at", { ascending: false })
    .limit(MAX_EVENTS_FOR_DASHBOARD);

  if (input?.dateFrom) {
    query = query.gte("punched_at", `${input.dateFrom}T00:00:00.000Z`);
  }
  if (input?.dateTo) {
    query = query.lte("punched_at", `${input.dateTo}T23:59:59.999Z`);
  }

  const { data, error } = await query;
  if (error) {
    if (isHrRelationMissing(error)) {
      return {
        status: "SCHEMA_NOT_APPLIED",
        message: "HR schema is not applied. Attendance dashboard is unavailable until migration.",
        rows: [],
        page: 1,
        pageSize: input?.pageSize ?? 20,
        total: 0,
        totalPages: 1,
        departments: [],
        campuses: [],
      };
    }
    return {
      status: "ERROR",
      message: error.message,
      rows: [],
      page: 1,
      pageSize: input?.pageSize ?? 20,
      total: 0,
      totalPages: 1,
      departments: [],
      campuses: [],
    };
  }

  const eventRows = data ?? [];
  const employeeIds = [
    ...new Set(eventRows.map((row) => row.hr_employee_id).filter(Boolean)),
  ] as string[];

  const employees =
    employeeIds.length > 0
      ? await supabase
          .from("hr_employees")
          .select("id, employee_code, full_name, department_id, primary_campus_id")
          .eq("institution_id", institutionId)
          .in("id", employeeIds)
      : { data: [] as {
          id: string;
          employee_code: string;
          full_name: string;
          department_id: string | null;
          primary_campus_id: string | null;
        }[], error: null };

  const employeeById = new Map((employees.data ?? []).map((row) => [row.id, row]));
  const departmentIds = [
    ...new Set(
      (employees.data ?? []).map((row) => row.department_id).filter(Boolean),
    ),
  ] as string[];
  const campusIds = [
    ...new Set(
      (employees.data ?? []).map((row) => row.primary_campus_id).filter(Boolean),
    ),
  ] as string[];

  const [departments, campuses] = await Promise.all([
    departmentIds.length
      ? supabase.from("hr_departments").select("id, name").in("id", departmentIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
    campusIds.length
      ? supabase.from("campuses").select("id, name").in("id", campusIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
  ]);

  const departmentName = new Map((departments.data ?? []).map((row) => [row.id, row.name]));
  const campusName = new Map((campuses.data ?? []).map((row) => [row.id, row.name]));

  const events: HrAttendanceEventInput[] = eventRows.map((row) => {
    const employee = row.hr_employee_id ? employeeById.get(row.hr_employee_id) : null;
    return {
      id: row.id,
      hrEmployeeId: row.hr_employee_id,
      vendorEmployeeCode: row.vendor_employee_code,
      punchedAt: row.punched_at,
      punchedAtRaw: row.punched_at_raw,
      sourceSystem: row.source_system,
      ingestedAt: row.ingested_at,
      employeeCode: employee?.employee_code ?? null,
      employeeName: employee?.full_name ?? null,
      departmentName: employee?.department_id
        ? departmentName.get(employee.department_id) ?? null
        : null,
      campusName: employee?.primary_campus_id
        ? campusName.get(employee.primary_campus_id) ?? null
        : null,
    };
  });

  const dayRows = buildAttendanceDayRows(events);
  const filtered = filterAttendanceDayRows(dayRows, {
    q: input?.q,
    department: input?.department,
    campus: input?.campus,
    employeeId: input?.employeeId,
    dateFrom: input?.dateFrom,
    dateTo: input?.dateTo,
  });
  const page = paginateRows(filtered, input?.page ?? 1, input?.pageSize ?? 20);
  const departmentOptions = [
    ...new Set(dayRows.map((row) => row.departmentName).filter(Boolean) as string[]),
  ].sort((a, b) => a.localeCompare(b));
  const campusOptions = [
    ...new Set(dayRows.map((row) => row.campusName).filter(Boolean) as string[]),
  ].sort((a, b) => a.localeCompare(b));

  return {
    status: "READY",
    rows: page.rows,
    page: page.page,
    pageSize: page.pageSize,
    total: page.total,
    totalPages: page.totalPages,
    departments: departmentOptions,
    campuses: campusOptions,
  };
}

export async function listHrEmployeePunchHistory(input: {
  employeeId: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<{ status: "READY" | "SCHEMA_NOT_APPLIED" | "ERROR"; items: HrPunchHistoryItem[]; message?: string }> {
  const session = await requireGlobalSuperAdmin();
  const institutionId = session.user.institution_id;
  if (!institutionId) {
    throw new AppError("FORBIDDEN", "Institution context is required for HR.");
  }
  if (!input.employeeId.trim()) {
    throw new AppError("VALIDATION_ERROR", "Employee id is required.");
  }

  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("hr_attendance_raw_events")
    .select(
      "id, punched_at, punched_at_raw, source_system, device_code, punch_direction, ingested_at",
    )
    .eq("institution_id", institutionId)
    .eq("hr_employee_id", input.employeeId)
    .eq("validation_state", "ACCEPTED")
    .order("punched_at", { ascending: false })
    .limit(500);

  if (input.dateFrom) query = query.gte("punched_at", `${input.dateFrom}T00:00:00.000Z`);
  if (input.dateTo) query = query.lte("punched_at", `${input.dateTo}T23:59:59.999Z`);

  const { data, error } = await query;
  if (error) {
    if (isHrRelationMissing(error)) {
      return { status: "SCHEMA_NOT_APPLIED", items: [], message: "HR schema is not applied." };
    }
    return { status: "ERROR", items: [], message: error.message };
  }

  return {
    status: "READY",
    items: (data ?? []).map((row) => ({
      id: row.id,
      punchedAt: row.punched_at,
      punchedAtRaw: row.punched_at_raw,
      punchLabel: formatPunchInKolkata(row.punched_at),
      sourceSystem: row.source_system,
      deviceCode: row.device_code,
      punchDirection: row.punch_direction,
      ingestedAt: row.ingested_at,
    })),
  };
}

export async function exportHrAttendanceDashboardCsv(input?: {
  q?: string;
  department?: string;
  campus?: string;
  employeeId?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<{ status: "READY" | "SCHEMA_NOT_APPLIED" | "ERROR"; csv?: string; message?: string }> {
  const allRows: HrAttendanceDayRow[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const chunk = await listHrAttendanceDashboard({
      ...input,
      page,
      pageSize: 100,
    });
    if (chunk.status !== "READY") {
      return { status: chunk.status, message: chunk.message };
    }
    allRows.push(...chunk.rows);
    totalPages = chunk.totalPages;
    page += 1;
  } while (page <= totalPages);

  const csv = toCsv(
    [
      "Employee Name",
      "Employee Code",
      "Department",
      "Campus",
      "Attendance Date",
      "Punch Timestamps",
      "Total Punches",
      "Import Source",
      "Last Imported At",
    ],
    allRows.map((row) => [
      row.employeeName,
      row.employeeCode,
      row.departmentName ?? "",
      row.campusName ?? "",
      row.attendanceDate,
      row.punchTimestamps.join(" | "),
      String(row.totalPunches),
      row.importSources.join(" | "),
      row.lastImportedAt,
    ]),
  );
  return { status: "READY", csv };
}
