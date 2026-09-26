import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";

export const PLACEMENT_REPORT_TYPES = ["companies", "drives", "students"] as const;
export type PlacementReportType = (typeof PLACEMENT_REPORT_TYPES)[number];

export const PLACEMENT_REPORT_TYPE_LABELS: Record<PlacementReportType, string> = {
  companies: "Company-wise",
  drives: "Drive-wise",
  students: "Student Journey",
};

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function parsePlacementReportsPageQuery(input: {
  report?: unknown;
  page?: unknown;
  pageSize?: unknown;
}): {
  report: PlacementReportType;
  page: number;
  pageSize: number;
} {
  const raw = typeof input.report === "string" ? input.report.trim().toLowerCase() : "";
  const report = (PLACEMENT_REPORT_TYPES as readonly string[]).includes(raw)
    ? (raw as PlacementReportType)
    : "companies";
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  return { report, page, pageSize };
}

export function placementReportsHref(next: {
  report: PlacementReportType;
  page?: number;
  pageSize?: number;
  basePath: string;
}) {
  const params = new URLSearchParams();
  params.set("report", next.report);
  params.set("page", String(next.page ?? 1));
  params.set("pageSize", String(next.pageSize ?? DEFAULT_PAGE_SIZE));
  return `${next.basePath}?${params.toString()}`;
}
