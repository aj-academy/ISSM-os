import type { IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import { PLACEMENT_DRIVE_STATUSES, type PlacementDriveStatus } from "@/types/placement";

const DRIVE_SORT_COLUMNS = [
  "job_role",
  "status",
  "title",
  "registration_opens_at",
  "registration_deadline",
  "drive_start_at",
] as const;

export type PlacementDriveOrderColumn = (typeof DRIVE_SORT_COLUMNS)[number] | "updated_at";

export type DriveListQuery = {
  page: number;
  pageSize: number;
  search: string;
  status: PlacementDriveStatus | "ALL";
  companyId: string | null;
  sort: IssmDataTableSortState;
  orderColumn: PlacementDriveOrderColumn;
  ascending: boolean;
};

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function parseDriveListQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  status?: unknown;
  companyId?: unknown;
  sortKey?: unknown;
  sortDirection?: unknown;
}): DriveListQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const requestedSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  const pageSize = (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(requestedSize)
    ? requestedSize
    : DEFAULT_PAGE_SIZE;
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const statusValue = typeof input.status === "string" ? input.status : "ALL";
  const status =
    statusValue === "ALL" || (PLACEMENT_DRIVE_STATUSES as readonly string[]).includes(statusValue)
      ? (statusValue as DriveListQuery["status"])
      : "ALL";
  const companyId =
    typeof input.companyId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.companyId)
      ? input.companyId
      : null;
  const sortKey = typeof input.sortKey === "string" ? input.sortKey.trim() : "";
  const sortDirection: "asc" | "desc" | null =
    input.sortDirection === "asc" || input.sortDirection === "desc" ? input.sortDirection : null;
  const sort: IssmDataTableSortState =
    (DRIVE_SORT_COLUMNS as readonly string[]).includes(sortKey) && sortDirection
      ? { key: sortKey, direction: sortDirection }
      : null;

  return {
    page,
    pageSize,
    search,
    status,
    companyId,
    sort,
    orderColumn: sort ? (sort.key as PlacementDriveOrderColumn) : "updated_at",
    ascending: sort ? sort.direction === "asc" : false,
  };
}

export function driveListOffset(query: DriveListQuery) {
  return (query.page - 1) * query.pageSize;
}
