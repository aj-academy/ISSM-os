import "server-only";

import {
  expandStudentJourneyRowsForCsv,
  formatPlacementCompanyReportCsv,
  formatPlacementDriveReportCsv,
  formatPlacementReportGeneratedAt,
  formatPlacementStudentJourneyReportCsv,
  placementCompanyReportHeaders,
  placementCompanyReportValues,
  placementDriveReportHeaders,
  placementDriveReportValues,
  placementReportDownloadFilename,
  placementReportLocalDate,
  placementStudentJourneyReportHeaders,
  PLACEMENT_REPORT_CSV_LIMIT_MESSAGE,
  PLACEMENT_REPORT_CSV_MAX_ROWS,
  PLACEMENT_REPORT_EMPTY_DOWNLOAD_MESSAGE,
} from "@/lib/placement/reports-export";
import { applyPlacementReportPeriod, formatPlacementPeriodLabel } from "@/lib/placement/reports-period";
import { buildPlacementReportWorkbook } from "@/lib/placement/reports-workbook";
import { summarizePlacementDriveReport } from "@/lib/placement/reports-aggregate";
import { civilTodayInTimeZone } from "@/lib/timetable/day-of-week";
import {
  parsePlacementReportsPageQuery,
  placementReportPeriodOnlyInput,
  placementReportServiceInput,
  type PlacementReportType,
} from "@/lib/placement/reports-page-query";
import { AppError } from "@/lib/errors/app-error";
import { assertCanViewPlacementReports } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import {
  collectPlacementCompanyReportRows,
  collectPlacementDriveReportRows,
  collectPlacementStudentJourneyReportRows,
  parsePlacementReportFiltersForExport,
  summarizePlacementReportPeriod,
} from "@/server/services/placement/reports";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

const XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async function reportingClock() {
  const session = await requirePlacementOperator();
  assertCanViewPlacementReports(session.roles, session.moduleRoles);
  const timeZone = (await getInstitutionTimezone(session.user.institution_id))?.trim() || "UTC";
  const today = civilTodayInTimeZone(timeZone) ?? civilTodayInTimeZone("UTC") ?? "1970-01-01";
  return { today, timeZone };
}

async function exportServiceInput(params: URLSearchParams) {
  const raw: Record<string, string> = {};
  params.forEach((value, key) => {
    if (key === "page" || key === "pageSize" || key === "format") return;
    raw[key] = value;
  });
  if (Object.prototype.hasOwnProperty.call(raw, "institutionId")) {
    throw new AppError(
      "FORBIDDEN",
      "Institution scope is derived from your session and cannot be supplied by the client.",
    );
  }
  const pageQuery = parsePlacementReportsPageQuery(raw);
  const clock = await reportingClock();
  const applied = applyPlacementReportPeriod(pageQuery, clock.today);
  if (applied.dateError) {
    throw new AppError("VALIDATION_ERROR", applied.dateError);
  }
  const serviceInput = placementReportServiceInput({
    ...applied,
    page: 1,
    pageSize: 20,
  });
  // Drop pagination — collectors return the full filtered set.
  delete (serviceInput as { page?: number }).page;
  delete (serviceInput as { pageSize?: number }).pageSize;
  // Validate through the same filter parser used by list services.
  parsePlacementReportFiltersForExport(serviceInput);
  return { report: applied.report as PlacementReportType, serviceInput, applied, timeZone: clock.timeZone };
}

function emptyDownload() {
  throw new AppError("VALIDATION_ERROR", PLACEMENT_REPORT_EMPTY_DOWNLOAD_MESSAGE);
}

function ensureWithinLimit(rowCount: number) {
  if (rowCount > PLACEMENT_REPORT_CSV_MAX_ROWS) {
    throw new AppError("VALIDATION_ERROR", PLACEMENT_REPORT_CSV_LIMIT_MESSAGE);
  }
}

/**
 * Authenticated Placement report CSV export.
 * Reuses collect* helpers (same filters/aggregation as list services); ignores UI pagination.
 */
export async function exportPlacementReportCsv(params: URLSearchParams): Promise<{
  filename: string;
  csv: string;
  report: PlacementReportType;
  rowCount: number;
}> {
  const { report, serviceInput, applied } = await exportServiceInput(params);
  const filename = placementReportDownloadFilename({ kind: report, extension: "csv", query: applied });

  if (report === "companies") {
    const rows = await collectPlacementCompanyReportRows(serviceInput);
    if (rows.length === 0) emptyDownload();
    ensureWithinLimit(rows.length);
    return {
      filename,
      csv: formatPlacementCompanyReportCsv(rows),
      report,
      rowCount: rows.length,
    };
  }

  if (report === "drives") {
    const rows = await collectPlacementDriveReportRows(serviceInput);
    if (rows.length === 0) emptyDownload();
    ensureWithinLimit(rows.length);
    return {
      filename,
      csv: formatPlacementDriveReportCsv(rows),
      report,
      rowCount: rows.length,
    };
  }

  const rows = await collectPlacementStudentJourneyReportRows(serviceInput);
  if (rows.length === 0) emptyDownload();
  // Limit applies to CSV lines (Student×Drive×Offer), not only journey rows.
  const expandedCount = expandStudentJourneyRowsForCsv(rows).length;
  ensureWithinLimit(expandedCount);
  return {
    filename,
    csv: formatPlacementStudentJourneyReportCsv(rows),
    report,
    rowCount: expandedCount,
  };
}

const REPORT_SHEET_NAMES: Record<PlacementReportType, string> = {
  companies: "Company-wise",
  drives: "Drive-wise",
  students: "Student Journey",
};

async function currentReportTable(
  report: PlacementReportType,
  serviceInput: Record<string, string | number>,
  timeZone: string,
) {
  if (report === "companies") {
    const rows = await collectPlacementCompanyReportRows(serviceInput);
    return {
      name: REPORT_SHEET_NAMES.companies,
      reportLabel: REPORT_SHEET_NAMES.companies,
      headers: placementCompanyReportHeaders(),
      rows: rows.map((row) => placementCompanyReportValues(row)),
      count: rows.length,
    };
  }
  if (report === "drives") {
    const rows = await collectPlacementDriveReportRows(serviceInput);
    const driveDate = (value: string | null) => placementReportLocalDate(value, timeZone);
    return {
      name: REPORT_SHEET_NAMES.drives,
      reportLabel: REPORT_SHEET_NAMES.drives,
      headers: placementDriveReportHeaders(),
      rows: rows.map((row) => placementDriveReportValues(row, driveDate)),
      count: rows.length,
    };
  }
  const rows = await collectPlacementStudentJourneyReportRows(serviceInput);
  return {
    name: REPORT_SHEET_NAMES.students,
    reportLabel: REPORT_SHEET_NAMES.students,
    headers: placementStudentJourneyReportHeaders(),
    rows: expandStudentJourneyRowsForCsv(rows),
    count: rows.length,
  };
}

/**
 * Excel download for the current report, or one workbook with every report
 * for the same period. Collectors ignore page/pageSize.
 */
export async function exportPlacementReportWorkbook(
  params: URLSearchParams,
  scope: "current" | "all",
): Promise<{ filename: string; body: Uint8Array; contentType: string; rowCount: number }> {
  const { report, serviceInput, applied, timeZone } = await exportServiceInput(params);
  const generatedAt = formatPlacementReportGeneratedAt(new Date(), timeZone);
  const periodLabel = formatPlacementPeriodLabel(applied);

  if (scope === "current") {
    const table = await currentReportTable(report, serviceInput, timeZone);
    if (table.count === 0) emptyDownload();
    ensureWithinLimit(table.rows.length);
    const summary = await summarizePlacementReportPeriod(
      placementReportPeriodOnlyInput(applied, "drives"),
    );
    const body = await buildPlacementReportWorkbook({
      periodLabel,
      generatedAt,
      summary,
      includeSummarySheet: false,
      tables: [table],
    });
    return {
      filename: placementReportDownloadFilename({ kind: report, extension: "xlsx", query: applied }),
      body,
      contentType: XLSX_CONTENT_TYPE,
      rowCount: table.rows.length,
    };
  }

  const periodInput = (next: PlacementReportType) => placementReportPeriodOnlyInput(applied, next);
  const companies = await collectPlacementCompanyReportRows(periodInput("companies"));
  const drives = await collectPlacementDriveReportRows(periodInput("drives"));
  const students = await collectPlacementStudentJourneyReportRows(periodInput("students"));
  if (companies.length === 0 && drives.length === 0 && students.length === 0) emptyDownload();
  const studentLines = expandStudentJourneyRowsForCsv(students);
  ensureWithinLimit(companies.length);
  ensureWithinLimit(drives.length);
  ensureWithinLimit(studentLines.length);
  const driveDate = (value: string | null) => placementReportLocalDate(value, timeZone);
  const body = await buildPlacementReportWorkbook({
    periodLabel,
    generatedAt,
    summary: summarizePlacementDriveReport(drives),
    includeSummarySheet: true,
    tables: [
      {
        name: REPORT_SHEET_NAMES.companies,
        reportLabel: REPORT_SHEET_NAMES.companies,
        headers: placementCompanyReportHeaders(),
        rows: companies.map((row) => placementCompanyReportValues(row)),
      },
      {
        name: REPORT_SHEET_NAMES.drives,
        reportLabel: REPORT_SHEET_NAMES.drives,
        headers: placementDriveReportHeaders(),
        rows: drives.map((row) => placementDriveReportValues(row, driveDate)),
      },
      {
        name: REPORT_SHEET_NAMES.students,
        reportLabel: REPORT_SHEET_NAMES.students,
        headers: placementStudentJourneyReportHeaders(),
        rows: studentLines,
      },
    ],
  });
  return {
    filename: placementReportDownloadFilename({ kind: "all", extension: "xlsx", query: applied }),
    body,
    contentType: XLSX_CONTENT_TYPE,
    rowCount: companies.length + drives.length + students.length,
  };
}
