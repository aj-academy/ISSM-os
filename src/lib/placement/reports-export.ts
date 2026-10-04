import { escapeCsvCell, toCsv } from "@/lib/imports/csv";
import { placementReportPeriodFileToken } from "@/lib/placement/reports-period";
import type {
  PlacementCompanyReportRow,
  PlacementDriveReportRow,
  PlacementJourneyOfferSummary,
  PlacementStudentJourneyRow,
} from "@/lib/placement/reports-types";
import type {
  PlacementReportPeriod,
  PlacementReportType,
  PlacementReportsPageQuery,
} from "@/lib/placement/reports-page-query";
import {
  PLACEMENT_COMPANY_STATUS_LABELS,
  PLACEMENT_DRIVE_STATUS_LABELS,
  PLACEMENT_JOINING_STATUS_LABELS,
  PLACEMENT_OFFER_STATUS_LABELS,
} from "@/types/placement";

/** Maximum CSV data rows (excluding header) per Placement report export. */
export const PLACEMENT_REPORT_CSV_MAX_ROWS = 10_000;

export const PLACEMENT_REPORT_CSV_LIMIT_MESSAGE =
  "CSV export is limited to 10,000 rows. Narrow the report filters and try again.";

export const PLACEMENT_REPORT_EMPTY_DOWNLOAD_MESSAGE = "No records to download.";

export const PLACEMENT_REPORT_EXPORT_PATH = "/api/placements/reports/export";

/**
 * Student Journey CSV grain: one row per Student × Drive × Offer.
 * Journeys with no offers emit a single row with blank offer/joining columns.
 * Multiple offers are preserved losslessly — no winning/best offer selection.
 */
export const PLACEMENT_STUDENT_JOURNEY_CSV_GRAIN = "student_drive_offer" as const;

const COMPANY_HEADERS = [
  "Company",
  "Status",
  "Drives",
  "Eligible",
  "Registered",
  "Present",
  "Final Selected",
  "Offers Issued",
  "Accepted",
  "Awaiting Joining",
  "Joined",
  "Not Joined",
] as const;

const DRIVE_HEADERS = [
  "Drive",
  "Company",
  "Job Role",
  "Location",
  "Status",
  "Drive Date",
  "Eligible",
  "Registered",
  "Present",
  "Final Selected",
  "Offers Issued",
  "Accepted",
  "Awaiting Joining",
  "Joined",
  "Not Joined",
] as const;

const STUDENT_HEADERS = [
  "Student",
  "Register Number",
  "Drive",
  "Company",
  "Eligibility",
  "Registration",
  "Attendance",
  "Assessment",
  "Selection",
  "Final Selection",
  "Offer Status",
  "Offer Date",
  "Expected Joining Date",
  "Joining Status",
  "Joining Outcome Date",
] as const;

function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

/**
 * Calendar date of an instant in the institution timezone.
 * Date-only values are kept as written so a stored civil date is not shifted.
 */
export function placementReportLocalDate(value: string | null | undefined, timeZone: string): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return "";
  let zone = "UTC";
  const requested = timeZone.trim();
  if (requested) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: requested }).format(new Date(ms));
      zone = requested;
    } catch {
      zone = "UTC";
    }
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return year && month && day ? `${year}-${month}-${day}` : "";
}

/** Date-only YYYY-MM-DD from ISO/date strings; empty when missing/invalid. */
export function placementReportCsvDate(value: string | null | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toISOString().slice(0, 10);
}

export function placementReportCsvFilename(report: PlacementReportType, stamp: string) {
  const safeStamp = /^\d{4}-\d{2}-\d{2}$/.test(stamp) ? stamp : "export";
  if (report === "companies") return `placement-company-report-${safeStamp}.csv`;
  if (report === "drives") return `placement-drive-report-${safeStamp}.csv`;
  return `placement-student-journey-report-${safeStamp}.csv`;
}

export function placementReportCsvStamp(now: Date = new Date()) {
  return now.toISOString().slice(0, 10);
}

function assertExportRowLimit(rowCount: number) {
  if (rowCount > PLACEMENT_REPORT_CSV_MAX_ROWS) {
    throw new Error("PLACEMENT_REPORT_CSV_LIMIT_EXCEEDED");
  }
}

export function placementCompanyReportValues(row: PlacementCompanyReportRow): (string | number)[] {
  return [
    row.company_name,
    PLACEMENT_COMPANY_STATUS_LABELS[row.company_status] ?? row.company_status,
    row.drive_count,
    row.eligible_students,
    row.registered_students,
    row.present_students,
    row.final_selected_students,
    row.offers_issued,
    row.offers_accepted,
    row.awaiting_joining,
    row.joined,
    row.not_joined,
  ];
}

export function formatPlacementCompanyReportCsv(rows: PlacementCompanyReportRow[]): string {
  assertExportRowLimit(rows.length);
  const body = rows.map((row) => placementCompanyReportValues(row).map((value) => cell(value)));
  return `\uFEFF${toCsv([...COMPANY_HEADERS], body)}`;
}

export function placementCompanyReportHeaders(): string[] {
  return [...COMPANY_HEADERS];
}

export function placementDriveReportValues(
  row: PlacementDriveReportRow,
  driveDate: (value: string | null) => string = placementReportCsvDate,
): (string | number)[] {
  return [
    row.drive_title,
    row.company_name,
    row.job_role,
    row.location,
    PLACEMENT_DRIVE_STATUS_LABELS[row.drive_status] ?? row.drive_status,
    driveDate(row.drive_start_at),
    row.eligible_students,
    row.registered_students,
    row.present_students,
    row.final_selected_students,
    row.offers_issued,
    row.offers_accepted,
    row.awaiting_joining,
    row.joined,
    row.not_joined,
  ];
}

export function formatPlacementDriveReportCsv(rows: PlacementDriveReportRow[]): string {
  assertExportRowLimit(rows.length);
  const body = rows.map((row) => placementDriveReportValues(row).map((value) => cell(value)));
  return `\uFEFF${toCsv([...DRIVE_HEADERS], body)}`;
}

export function placementDriveReportHeaders(): string[] {
  return [...DRIVE_HEADERS];
}

function journeyBaseCells(row: PlacementStudentJourneyRow): string[] {
  return [
    cell(row.full_name),
    cell(row.register_number),
    cell(row.drive_title),
    cell(row.company_name),
    cell(row.eligibility),
    cell(row.registration),
    cell(row.attendance),
    cell(row.assessment),
    cell(row.selection_summary),
    cell(row.final_selection),
  ];
}

function joiningOutcomeDate(offer: PlacementJourneyOfferSummary): string {
  const joining = offer.joining;
  if (!joining) return "";
  if (joining.status === "JOINED") return placementReportCsvDate(joining.actual_joining_date);
  if (joining.status === "NOT_JOINED") {
    return joining.finalized_at ? placementReportCsvDate(joining.finalized_at) : "";
  }
  return "";
}

function offerCells(offer: PlacementJourneyOfferSummary | null): string[] {
  if (!offer) {
    return ["", "", "", "", ""];
  }
  return [
    cell(PLACEMENT_OFFER_STATUS_LABELS[offer.status] ?? offer.status),
    placementReportCsvDate(offer.offer_date),
    placementReportCsvDate(offer.expected_joining_date),
    offer.joining
      ? cell(PLACEMENT_JOINING_STATUS_LABELS[offer.joining.status] ?? offer.joining.status)
      : "",
    joiningOutcomeDate(offer),
  ];
}

/**
 * Expand Student Journey rows to Student × Drive × Offer CSV lines.
 * No offer → one blank-offer row. Multiple offers → one CSV line each.
 */
export function expandStudentJourneyRowsForCsv(
  rows: PlacementStudentJourneyRow[],
): string[][] {
  const out: string[][] = [];
  for (const row of rows) {
    const base = journeyBaseCells(row);
    if (row.offers.length === 0) {
      out.push([...base, ...offerCells(null)]);
      continue;
    }
    for (const offer of row.offers) {
      out.push([...base, ...offerCells(offer)]);
    }
  }
  return out;
}

export function formatPlacementStudentJourneyReportCsv(
  rows: PlacementStudentJourneyRow[],
): string {
  const body = expandStudentJourneyRowsForCsv(rows);
  assertExportRowLimit(body.length);
  return `\uFEFF${toCsv([...STUDENT_HEADERS], body)}`;
}

export function placementStudentJourneyReportHeaders(): string[] {
  return [...STUDENT_HEADERS];
}

/** Query string for the current report download (never page/pageSize/institutionId). */
export function placementReportExportHref(query: {
  report: PlacementReportType;
  search?: string;
  companyStatus?: string;
  companyId?: string | null;
  driveId?: string | null;
  driveStatus?: string;
  offerStatus?: string;
  joiningStatus?: string;
  dateFrom?: string | null;
  dateTo?: string | null;
  period?: string | null;
  week?: string | null;
  month?: string | null;
}) {
  const params = new URLSearchParams();
  params.set("report", query.report);
  const period = query.period && query.period !== "all" ? query.period : null;
  const suppressDates = period === "week" || period === "month";
  const optional: [string, string | null | undefined][] = [
    ["search", query.search],
    ["companyStatus", query.companyStatus === "ALL" ? null : query.companyStatus],
    ["companyId", query.companyId],
    ["driveId", query.driveId],
    ["driveStatus", query.driveStatus === "ALL" ? null : query.driveStatus],
    ["offerStatus", query.offerStatus === "ALL" ? null : query.offerStatus],
    ["joiningStatus", query.joiningStatus === "ALL" ? null : query.joiningStatus],
    ["dateFrom", suppressDates ? null : query.dateFrom],
    ["dateTo", suppressDates ? null : query.dateTo],
    ["period", period],
    ["week", period === "week" ? query.week : null],
    ["month", period === "month" ? query.month : null],
  ];
  for (const [key, value] of optional) {
    if (value) params.set(key, value);
  }
  return `${PLACEMENT_REPORT_EXPORT_PATH}?${params.toString()}`;
}

/** Re-export escape for tests that assert formula protection on Placement export path. */
export { escapeCsvCell };

export function placementReportDownloadFilename(input: {
  kind: PlacementReportType | "all";
  extension: "csv" | "xlsx";
  query: Pick<PlacementReportsPageQuery, "period" | "week" | "month" | "dateFrom" | "dateTo">;
}): string {
  const token = placementReportPeriodFileToken(input.query);
  if (input.kind === "all") {
    if (input.query.period === "week") return `ISSM_Placement_Weekly_Report_${token}.xlsx`;
    return `ISSM_Placement_Report_${token}.xlsx`;
  }
  const stem =
    input.kind === "companies"
      ? "ISSM_Placement_Company_Report"
      : input.kind === "drives"
        ? "ISSM_Placement_Drive_Report"
        : "ISSM_Placement_Student_Journey";
  return `${stem}_${token}.${input.extension}`;
}

export function formatPlacementReportGeneratedAt(now: Date, timeZone: string): string {
  const zone = timeZone.trim() || "UTC";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(now);
  }
}

export type { PlacementReportPeriod };
