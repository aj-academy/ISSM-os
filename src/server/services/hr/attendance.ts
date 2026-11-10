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
import { isHrRelationMissing } from "@/server/services/hr/schema";

const MAX_CSV_BYTES = 2_000_000;
const MAX_EVENTS_FOR_DASHBOARD = 5_000;

export type HrAttendancePreviewResult = {
  status: "READY" | "SCHEMA_NOT_APPLIED" | "ERROR";
  message?: string;
  summary: HrAttendanceImportSummary;
  preview: HrAttendanceImportPreview | null;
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
  institutionId: string,
  hashes: string[],
) {
  const existing = new Set<string>();
  const unique = [...new Set(hashes.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const { data, error } = await supabase
      .from("hr_attendance_raw_events")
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
  let preview = previewAttendanceImport({
    sourceSystem,
    csvText: input.csvText,
    employeeCodeToId: codeMap,
  });

  const hashes = preview.rows.map((row) => row.contentHash).filter(Boolean);
  const hashLookup = await loadExistingHashesForPreview(supabase, institutionId, hashes);
  if (hashLookup.missing) {
    return {
      status: "SCHEMA_NOT_APPLIED",
      message:
        "HR schema migration is prepared but not applied. CSV preview ran in memory only; commit is unavailable.",
      summary: summarizeAttendanceImportPreview(preview),
      preview,
      filename: input.filename ?? null,
    };
  }
  preview = applyExistingHashDuplicates(preview, hashLookup.existing);
  return {
    status: "READY",
    summary: summarizeAttendanceImportPreview(preview),
    preview,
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
      message: previewResult.message ?? "HR schema is not applied.",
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
  if (summary.importableRecords < 1) {
    return {
      status: "NOTHING_TO_IMPORT",
      message: "No importable records after validation, mapping, and duplicate checks.",
      summary,
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: batch, error: batchError } = await supabase
    .from("hr_attendance_import_batches")
    .insert({
      institution_id: institutionId,
      source_system: preview.sourceSystem,
      original_filename: input.filename ?? null,
      status: "PREVIEWED",
      row_count: summary.totalRecords,
      accepted_count: summary.importableRecords,
      duplicate_count: summary.duplicateRecords,
      unmatched_count: summary.unmatchedEmployeeCodes,
      invalid_count: preview.invalidCount,
      notes: "GSA CSV attendance import",
    })
    .select("id")
    .single();

  if (batchError || !batch) {
    if (isHrRelationMissing(batchError)) {
      return {
        status: "SCHEMA_NOT_APPLIED",
        message: "HR schema is not applied on this database.",
        summary,
      };
    }
    throw new AppError("INTERNAL_ERROR", "Unable to create attendance import batch.");
  }

  const inserts = buildAttendanceRawEventInserts({
    institutionId,
    importBatchId: batch.id,
    sourceSystem: preview.sourceSystem,
    rows: preview.rows,
  });

  let insertedCount = 0;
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
      // Fallback: insert one-by-one skipping unique conflicts for idempotency.
      if (String(error.code) === "23505" || /duplicate|unique/i.test(error.message)) {
        for (const row of chunk) {
          const single = await supabase.from("hr_attendance_raw_events").insert(row).select("id");
          if (!single.error) insertedCount += single.data?.length ?? 0;
          else if (String(single.error.code) !== "23505" && !/duplicate|unique/i.test(single.error.message)) {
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
    dateFrom: input?.dateFrom,
    dateTo: input?.dateTo,
  });
  const page = paginateRows(filtered, input?.page ?? 1, input?.pageSize ?? 20);
  const departmentOptions = [
    ...new Set(dayRows.map((row) => row.departmentName).filter(Boolean) as string[]),
  ].sort((a, b) => a.localeCompare(b));

  return {
    status: "READY",
    rows: page.rows,
    page: page.page,
    pageSize: page.pageSize,
    total: page.total,
    totalPages: page.totalPages,
    departments: departmentOptions,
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
