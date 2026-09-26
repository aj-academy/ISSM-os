import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import { isCivilDate } from "@/lib/placement/reports-query";
import {
  PLACEMENT_COMPANY_STATUSES,
  PLACEMENT_DRIVE_STATUSES,
  PLACEMENT_JOINING_STATUSES,
  PLACEMENT_OFFER_STATUSES,
  type PlacementCompanyStatus,
  type PlacementDriveStatus,
  type PlacementJoiningStatus,
  type PlacementOfferStatus,
} from "@/types/placement";

export const PLACEMENT_REPORT_TYPES = ["companies", "drives", "students"] as const;
export type PlacementReportType = (typeof PLACEMENT_REPORT_TYPES)[number];

export const PLACEMENT_REPORT_TYPE_LABELS: Record<PlacementReportType, string> = {
  companies: "Company-wise",
  drives: "Drive-wise",
  students: "Student Journey",
};

export const PLACEMENT_REPORT_SEARCH_MAX_LENGTH = 100;

export const PLACEMENT_REPORT_DATE_RANGE_ERROR =
  "Drive date from must be on or before drive date to.";

export type PlacementReportsPageFilters = {
  search: string;
  companyStatus: PlacementCompanyStatus | "ALL";
  companyId: string | null;
  driveId: string | null;
  driveStatus: PlacementDriveStatus | "ALL";
  offerStatus: PlacementOfferStatus | "ALL";
  joiningStatus: PlacementJoiningStatus | "ALL";
  dateFrom: string | null;
  dateTo: string | null;
};

export type PlacementReportFilterKey = keyof PlacementReportsPageFilters;

export type PlacementReportsPageQuery = PlacementReportsPageFilters & {
  report: PlacementReportType;
  page: number;
  pageSize: number;
  dateError: string | null;
};

/** URL/query key order is stable so hrefs are deterministic. */
export const PLACEMENT_REPORT_FILTER_KEYS: Record<PlacementReportType, readonly PlacementReportFilterKey[]> = {
  companies: ["search", "companyStatus", "dateFrom", "dateTo"],
  drives: ["search", "companyId", "driveStatus", "dateFrom", "dateTo"],
  students: ["search", "companyId", "driveId", "offerStatus", "joiningStatus"],
};

export const EMPTY_PLACEMENT_REPORT_FILTERS: PlacementReportsPageFilters = {
  search: "",
  companyStatus: "ALL",
  companyId: null,
  driveId: null,
  driveStatus: "ALL",
  offerStatus: "ALL",
  joiningStatus: "ALL",
  dateFrom: null,
  dateTo: null,
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

function parseEnum<T extends string>(value: unknown, allowed: readonly T[]): T | "ALL" {
  const raw = typeof value === "string" ? value.trim().toUpperCase() : "";
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : "ALL";
}

function parseUuid(value: unknown): string | null {
  const raw = typeof value === "string" ? value.trim() : "";
  return UUID_RE.test(raw) ? raw.toLowerCase() : null;
}

function parseCivilDate(value: unknown): string | null {
  const raw = typeof value === "string" ? value.trim() : "";
  return isCivilDate(raw) ? raw : null;
}

function parseSearch(value: unknown): string {
  const raw = typeof value === "string" ? value : "";
  return raw.replace(/\s+/g, " ").trim().slice(0, PLACEMENT_REPORT_SEARCH_MAX_LENGTH);
}

function isFilterActive(filters: PlacementReportsPageFilters, key: PlacementReportFilterKey) {
  const value = filters[key];
  return value !== null && value !== "" && value !== "ALL";
}

/** Keep only filters meaningful for the report; everything else resets to its default. */
export function pickPlacementReportFilters(
  report: PlacementReportType,
  filters: Partial<PlacementReportsPageFilters>,
): PlacementReportsPageFilters {
  const picked: PlacementReportsPageFilters = { ...EMPTY_PLACEMENT_REPORT_FILTERS };
  for (const key of PLACEMENT_REPORT_FILTER_KEYS[report]) {
    const value = filters[key];
    if (value !== undefined) {
      (picked as Record<PlacementReportFilterKey, unknown>)[key] = value;
    }
  }
  return picked;
}

/**
 * Parse /placements/reports search params. Unknown keys (including institutionId)
 * are ignored — institution scope always comes from the session.
 */
export function parsePlacementReportsPageQuery(
  input: Record<string, unknown>,
): PlacementReportsPageQuery {
  const rawReport = first(input.report);
  const reportKey = typeof rawReport === "string" ? rawReport.trim().toLowerCase() : "";
  const report = (PLACEMENT_REPORT_TYPES as readonly string[]).includes(reportKey)
    ? (reportKey as PlacementReportType)
    : "companies";
  const page = toPositiveInt(first(input.page), DEFAULT_PAGE);
  const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(first(input.pageSize), DEFAULT_PAGE_SIZE));

  const filters = pickPlacementReportFilters(report, {
    search: parseSearch(first(input.search)),
    companyStatus: parseEnum(first(input.companyStatus), PLACEMENT_COMPANY_STATUSES),
    companyId: parseUuid(first(input.companyId)),
    driveId: parseUuid(first(input.driveId)),
    driveStatus: parseEnum(first(input.driveStatus), PLACEMENT_DRIVE_STATUSES),
    offerStatus: parseEnum(first(input.offerStatus), PLACEMENT_OFFER_STATUSES),
    joiningStatus: parseEnum(first(input.joiningStatus), PLACEMENT_JOINING_STATUSES),
    dateFrom: parseCivilDate(first(input.dateFrom)),
    dateTo: parseCivilDate(first(input.dateTo)),
  });

  const dateError =
    filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo
      ? PLACEMENT_REPORT_DATE_RANGE_ERROR
      : null;

  return { report, page, pageSize, dateError, ...filters };
}

export function hasActivePlacementReportFilters(
  report: PlacementReportType,
  filters: PlacementReportsPageFilters,
) {
  return PLACEMENT_REPORT_FILTER_KEYS[report].some((key) => isFilterActive(filters, key));
}

/** Service input: only the active filters for this report, never institution scope. */
export function placementReportServiceInput(query: PlacementReportsPageQuery) {
  const input: Record<string, string | number> = { page: query.page, pageSize: query.pageSize };
  for (const key of PLACEMENT_REPORT_FILTER_KEYS[query.report]) {
    if (isFilterActive(query, key)) {
      input[key] = query[key] as string;
    }
  }
  return input;
}

export function placementReportsHref(next: {
  report: PlacementReportType;
  page?: number;
  pageSize?: number;
  filters?: Partial<PlacementReportsPageFilters>;
  basePath: string;
}) {
  const params = new URLSearchParams();
  params.set("report", next.report);
  const filters = pickPlacementReportFilters(next.report, next.filters ?? {});
  for (const key of PLACEMENT_REPORT_FILTER_KEYS[next.report]) {
    if (isFilterActive(filters, key)) {
      params.set(key, String(filters[key]));
    }
  }
  params.set("page", String(next.page ?? DEFAULT_PAGE));
  params.set("pageSize", String(next.pageSize ?? DEFAULT_PAGE_SIZE));
  return `${next.basePath}?${params.toString()}`;
}

/**
 * Switching reports carries only filters that mean the same thing in both reports.
 * Search is not carried: it targets different columns per report.
 */
export function placementReportSwitchHref(next: {
  from: PlacementReportType;
  to: PlacementReportType;
  filters: PlacementReportsPageFilters;
  pageSize: number;
  basePath: string;
}) {
  const shared = PLACEMENT_REPORT_FILTER_KEYS[next.to].filter(
    (key) => key !== "search" && PLACEMENT_REPORT_FILTER_KEYS[next.from].includes(key),
  );
  const carried: Partial<PlacementReportsPageFilters> = {};
  for (const key of shared) {
    (carried as Record<PlacementReportFilterKey, unknown>)[key] = next.filters[key];
  }
  return placementReportsHref({
    basePath: next.basePath,
    report: next.to,
    page: DEFAULT_PAGE,
    pageSize: next.pageSize,
    filters: carried,
  });
}

export function placementReportClearHref(next: {
  report: PlacementReportType;
  pageSize: number;
  basePath: string;
}) {
  return placementReportsHref({
    basePath: next.basePath,
    report: next.report,
    page: DEFAULT_PAGE,
    pageSize: next.pageSize,
  });
}

export function placementCompanyDrivesHref(next: {
  companyId: string;
  dateFrom?: string | null;
  dateTo?: string | null;
  pageSize?: number;
  basePath: string;
}) {
  return placementReportsHref({
    basePath: next.basePath,
    report: "drives",
    page: DEFAULT_PAGE,
    pageSize: next.pageSize,
    filters: { companyId: next.companyId, dateFrom: next.dateFrom ?? null, dateTo: next.dateTo ?? null },
  });
}

export function placementDriveStudentsHref(next: {
  driveId: string;
  companyId: string;
  pageSize?: number;
  basePath: string;
}) {
  return placementReportsHref({
    basePath: next.basePath,
    report: "students",
    page: DEFAULT_PAGE,
    pageSize: next.pageSize,
    filters: { driveId: next.driveId, companyId: next.companyId },
  });
}
