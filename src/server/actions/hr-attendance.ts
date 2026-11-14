"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { HrAttendanceImportPreview } from "@/lib/hr/attendance-import";
import type { HrAttendanceImportSummary } from "@/lib/hr/attendance-import";
import type { HrDailySummaryImportPreview } from "@/lib/hr/essl-daily-summary-import";
import type { HrAttendanceDayRow } from "@/lib/hr/attendance-dashboard";
import {
  approveHrVendorCompanyMap,
  commitHrAttendanceCsv,
  exportHrAttendanceDashboardCsv,
  listHrAttendanceDashboard,
  listHrEmployeePunchHistory,
  listHrVendorCompanyMaps,
  previewHrAttendanceCsv,
  type HrPunchHistoryItem,
  type HrVendorCompanyMapItem,
} from "@/server/services/hr/attendance";

const HR_PATH = "/super-admin/hr";

export type HrAttendanceActionResult =
  | {
      ok: true;
      message: string;
      summary?: HrAttendanceImportSummary;
      preview?: HrAttendanceImportPreview | null;
      dailyPreview?: HrDailySummaryImportPreview | null;
      batchId?: string;
      insertedCount?: number;
      csv?: string;
      rows?: HrAttendanceDayRow[];
      page?: number;
      pageSize?: number;
      total?: number;
      totalPages?: number;
      departments?: string[];
      campuses?: string[];
      campusOptions?: { id: string; name: string }[];
      companyMaps?: HrVendorCompanyMapItem[];
      history?: HrPunchHistoryItem[];
      schemaStatus?: string;
    }
  | { ok: false; message: string; schemaStatus?: string };

function safeFail(error: unknown, context: string): HrAttendanceActionResult {
  const safe = toSafeClientError(error);
  if (safe.code === "INTERNAL_ERROR") {
    logger.error(context, {
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return { ok: false, message: safe.message };
}

export async function previewHrAttendanceCsvAction(input: {
  csvText: string;
  filename?: string | null;
}): Promise<HrAttendanceActionResult> {
  try {
    const result = await previewHrAttendanceCsv(input);
    return {
      ok: true,
      message:
        result.status === "SCHEMA_NOT_APPLIED"
          ? result.message ?? "Schema not applied."
          : "Attendance CSV preview ready.",
      summary: result.summary,
      preview: result.preview,
      dailyPreview: result.dailyPreview ?? null,
      schemaStatus: result.status,
    };
  } catch (error) {
    return safeFail(error, "HR attendance CSV preview failed");
  }
}

export async function commitHrAttendanceCsvAction(input: {
  csvText: string;
  filename?: string | null;
  confirm: boolean;
}): Promise<HrAttendanceActionResult> {
  try {
    const result = await commitHrAttendanceCsv(input);
    if (result.status === "COMMITTED") {
      revalidatePath(HR_PATH);
    }
    return {
      ok: result.status === "COMMITTED" || result.status === "NOTHING_TO_IMPORT",
      message: result.message,
      summary: result.summary,
      batchId: result.batchId,
      insertedCount: result.insertedCount,
      schemaStatus: result.status,
    };
  } catch (error) {
    return safeFail(error, "HR attendance CSV commit failed");
  }
}

export async function listHrAttendanceDashboardAction(input?: {
  q?: string;
  department?: string;
  campus?: string;
  employeeId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}): Promise<HrAttendanceActionResult> {
  try {
    const result = await listHrAttendanceDashboard(input);
    return {
      ok: true,
      message: result.message ?? "Attendance dashboard loaded.",
      rows: result.rows,
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
      departments: result.departments,
      campuses: result.campuses,
      schemaStatus: result.status,
    };
  } catch (error) {
    return safeFail(error, "HR attendance dashboard failed");
  }
}

export async function exportHrAttendanceDashboardCsvAction(input?: {
  q?: string;
  department?: string;
  campus?: string;
  employeeId?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<HrAttendanceActionResult> {
  try {
    const result = await exportHrAttendanceDashboardCsv(input);
    if (result.status !== "READY" || !result.csv) {
      return { ok: false, message: result.message ?? "CSV export unavailable." };
    }
    return { ok: true, message: "Export ready.", csv: result.csv };
  } catch (error) {
    return safeFail(error, "HR attendance CSV export failed");
  }
}

export async function listHrEmployeePunchHistoryAction(input: {
  employeeId: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<HrAttendanceActionResult> {
  try {
    const result = await listHrEmployeePunchHistory(input);
    return {
      ok: true,
      message: result.message ?? "Punch history loaded.",
      history: result.items,
      schemaStatus: result.status,
    };
  } catch (error) {
    return safeFail(error, "HR punch history failed");
  }
}

export async function listHrVendorCompanyMapsAction(): Promise<HrAttendanceActionResult> {
  try {
    const result = await listHrVendorCompanyMaps();
    return {
      ok: true,
      message: result.message ?? "Vendor company maps loaded.",
      companyMaps: result.items,
      campusOptions: result.campuses,
      schemaStatus: result.status,
    };
  } catch (error) {
    return safeFail(error, "HR vendor company maps failed");
  }
}

export async function approveHrVendorCompanyMapAction(input: {
  vendorCompanyLabel: string;
  campusId: string;
  confirm: boolean;
  notes?: string | null;
}): Promise<HrAttendanceActionResult> {
  try {
    const result = await approveHrVendorCompanyMap(input);
    if (result.status === "SAVED") {
      revalidatePath(HR_PATH);
    }
    return {
      ok: result.status === "SAVED",
      message: result.message,
      companyMaps: result.item ? [result.item] : undefined,
      schemaStatus: result.status,
    };
  } catch (error) {
    return safeFail(error, "HR vendor company map approve failed");
  }
}
