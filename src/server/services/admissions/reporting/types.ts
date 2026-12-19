import type { AdmissionsReportFilters } from "@/lib/admissions/reporting-filters";

export type AdmissionsReportColumn = { key: string; label: string };
export type AdmissionsReportSummaryStat = { label: string; value: string | number };
export type AdmissionsReportRow = Record<string, string | number | null>;

export type AdmissionsReportPagination = {
  page: number;
  pageSize: number;
  totalRows: number;
};

export type AdmissionsReportCallHistoryItem = {
  id: string;
  calledAt: string;
  status: string;
  remarks: string;
  counsellor: string;
};

export type AdmissionsReportResult<TReportId extends string = string> = {
  reportId: TReportId;
  title: string;
  dateRangeLabel: string;
  columns: AdmissionsReportColumn[];
  rows: AdmissionsReportRow[];
  summary: AdmissionsReportSummaryStat[];
  appliedFilters: AdmissionsReportFilters;
  truncated: boolean;
  pagination?: AdmissionsReportPagination;
  callHistoryByRow?: AdmissionsReportCallHistoryItem[][];
};
