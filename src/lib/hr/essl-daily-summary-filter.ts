import type { HrDailySummaryImportRow } from "./essl-daily-summary-import";

export type DailySummaryPreviewFilterOptions = {
  flag?: string;
  validationState?: string;
  companyMappingStatus?: string;
  employeeMapped?: "ALL" | "MAPPED" | "UNMATCHED";
  dateFrom?: string;
  dateTo?: string;
  q?: string;
};

export function filterDailySummaryPreviewRows(
  rows: HrDailySummaryImportRow[],
  opts: DailySummaryPreviewFilterOptions,
) {
  const flag = opts.flag?.trim().toUpperCase() ?? "";
  const state = opts.validationState?.trim().toUpperCase() ?? "";
  const companyStatus = opts.companyMappingStatus?.trim().toUpperCase() ?? "";
  const q = opts.q?.trim().toLowerCase() ?? "";
  return rows.filter((row) => {
    if (opts.dateFrom && (row.attendanceDate ?? "") < opts.dateFrom) return false;
    if (opts.dateTo && (row.attendanceDate ?? "") > opts.dateTo) return false;
    if (state && state !== "ALL" && row.validationState !== state) return false;
    if (companyStatus && companyStatus !== "ALL" && row.companyMappingStatus !== companyStatus) {
      return false;
    }
    if (opts.employeeMapped === "MAPPED" && !row.hrEmployeeId) return false;
    if (opts.employeeMapped === "UNMATCHED" && row.hrEmployeeId) return false;
    if (flag && flag !== "ALL") {
      if (flag === "MISSING_OUT" && !row.reviewFlags.includes("MISSING_OUT")) return false;
      if (flag === "SE_MARKER" && !row.reviewFlags.includes("SE_MARKER")) return false;
      if (flag === "AMBIGUOUS_PUNCH_TOKEN" && !row.reviewFlags.includes("AMBIGUOUS_PUNCH_TOKEN")) {
        return false;
      }
      if (flag === "BLOCKED_MAPPING" && row.validationState !== "BLOCKED_MAPPING") return false;
      if (flag === "COMPANY_UNMAPPED" && !row.reviewFlags.includes("COMPANY_UNMAPPED")) return false;
    }
    if (!q) return true;
    return (
      row.vendorEmployeeCode.toLowerCase().includes(q) ||
      (row.vendorCompany ?? "").toLowerCase().includes(q) ||
      (row.vendorStatus ?? "").toLowerCase().includes(q) ||
      (row.vendorDepartment ?? "").toLowerCase().includes(q)
    );
  });
}
