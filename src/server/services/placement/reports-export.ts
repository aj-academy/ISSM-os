import "server-only";

import {
  expandStudentJourneyRowsForCsv,
  formatPlacementCompanyReportCsv,
  formatPlacementDriveReportCsv,
  formatPlacementStudentJourneyReportCsv,
  placementReportCsvFilename,
  placementReportCsvStamp,
  PLACEMENT_REPORT_CSV_LIMIT_MESSAGE,
  PLACEMENT_REPORT_CSV_MAX_ROWS,
} from "@/lib/placement/reports-export";
import {
  parsePlacementReportsPageQuery,
  placementReportServiceInput,
  type PlacementReportType,
} from "@/lib/placement/reports-page-query";
import { AppError } from "@/lib/errors/app-error";
import {
  collectPlacementCompanyReportRows,
  collectPlacementDriveReportRows,
  collectPlacementStudentJourneyReportRows,
  parsePlacementReportFiltersForExport,
} from "@/server/services/placement/reports";

function exportServiceInput(params: URLSearchParams) {
  const raw: Record<string, string> = {};
  params.forEach((value, key) => {
    if (key === "page" || key === "pageSize") return;
    raw[key] = value;
  });
  if (Object.prototype.hasOwnProperty.call(raw, "institutionId")) {
    throw new AppError(
      "FORBIDDEN",
      "Institution scope is derived from your session and cannot be supplied by the client.",
    );
  }
  const pageQuery = parsePlacementReportsPageQuery(raw);
  if (pageQuery.dateError) {
    throw new AppError("VALIDATION_ERROR", pageQuery.dateError);
  }
  const serviceInput = placementReportServiceInput({
    ...pageQuery,
    page: 1,
    pageSize: 20,
  });
  // Drop pagination — collectors return the full filtered set.
  delete (serviceInput as { page?: number }).page;
  delete (serviceInput as { pageSize?: number }).pageSize;
  // Validate through the same filter parser used by list services.
  parsePlacementReportFiltersForExport(serviceInput);
  return { report: pageQuery.report as PlacementReportType, serviceInput };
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
  const { report, serviceInput } = exportServiceInput(params);
  const stamp = placementReportCsvStamp();
  const filename = placementReportCsvFilename(report, stamp);

  if (report === "companies") {
    const rows = await collectPlacementCompanyReportRows(serviceInput);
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
    ensureWithinLimit(rows.length);
    return {
      filename,
      csv: formatPlacementDriveReportCsv(rows),
      report,
      rowCount: rows.length,
    };
  }

  const rows = await collectPlacementStudentJourneyReportRows(serviceInput);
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
