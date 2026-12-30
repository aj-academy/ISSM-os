import type { EmailTypoWarning } from "@/lib/imports/email-typos";

export const IMPORT_ROW_PAGE_SIZES = [25, 50, 100, "ALL"] as const;
export type ImportRowPageSize = (typeof IMPORT_ROW_PAGE_SIZES)[number];

export const IMPORT_ROW_FILTERS = ["ALL", "VALID", "INVALID", "CONFLICT", "IMPORTED", "FAILED"] as const;
export type ImportRowFilter = (typeof IMPORT_ROW_FILTERS)[number];

/** Filter name shown to users -> stored `import_job_rows.status`. */
export const IMPORT_ROW_FILTER_STATUS: Record<Exclude<ImportRowFilter, "ALL">, string> = {
  VALID: "VALID",
  INVALID: "INVALID",
  CONFLICT: "SKIPPED_DUPLICATE",
  IMPORTED: "IMPORTED",
  FAILED: "FAILED",
};

export const IMPORT_ROW_STATUS_LABELS: Record<string, string> = {
  VALID: "Valid",
  INVALID: "Invalid",
  SKIPPED_DUPLICATE: "Conflict",
  IMPORTED: "Imported",
  FAILED: "Failed",
};

export type ImportPreviewRow = {
  id: string;
  /** Row number in the source spreadsheet (header is row 1). */
  rowNumber: number;
  status: string;
  identifier: string;
  name: string;
  email: string;
  placement: string;
  errors: string[];
  emailWarning: string | null;
};

export type ImportRowsPage = {
  rows: ImportPreviewRow[];
  total: number;
  page: number;
  pageSize: ImportRowPageSize;
};

export type FlaggedImportEmail = EmailTypoWarning & {
  rowNumber: number;
  email: string;
  status: string;
};

export type ImportProgress = {
  jobId: string;
  status: string;
  total: number;
  processed: number;
  imported: number;
  skipped: number;
  failed: number;
  remaining: number;
};

export function parseImportRowPageSize(value: unknown): ImportRowPageSize {
  if (String(value).toUpperCase() === "ALL") return "ALL";
  const size = Number(value);
  return size === 50 || size === 100 ? size : 25;
}

export function parseImportRowFilter(value: unknown): ImportRowFilter {
  const filter = String(value ?? "ALL").toUpperCase();
  return (IMPORT_ROW_FILTERS as readonly string[]).includes(filter) ? (filter as ImportRowFilter) : "ALL";
}

/** Visible slice for a fixed-row-height list, with overscan above and below. */
export function visibleRowWindow(input: {
  scrollTop: number;
  viewportHeight: number;
  rowHeight: number;
  total: number;
  overscan?: number;
}): { start: number; end: number } {
  const overscan = input.overscan ?? 10;
  const first = Math.floor(Math.max(0, input.scrollTop) / input.rowHeight);
  const visible = Math.ceil(input.viewportHeight / input.rowHeight);
  const start = Math.max(0, Math.min(first, input.total) - overscan);
  return { start, end: Math.min(input.total, first + visible + overscan) };
}
