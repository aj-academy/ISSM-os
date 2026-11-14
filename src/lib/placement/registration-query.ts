import type { IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import { PLACEMENT_REGISTRATION_STATUSES } from "@/types/placement";

const REGISTRATION_SORT_COLUMNS = ["status", "responded_at"] as const;

export type RegistrationListFilter = "ALL" | (typeof PLACEMENT_REGISTRATION_STATUSES)[number];

export type RegistrationOrderColumn = (typeof REGISTRATION_SORT_COLUMNS)[number];

export type RegistrationListQuery = {
  page: number;
  pageSize: number;
  search: string;
  driveId?: string;
  filter: RegistrationListFilter;
  sort: IssmDataTableSortState;
  orderColumn: RegistrationOrderColumn;
  ascending: boolean;
};

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function parseRegistrationListQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  driveId?: unknown;
  filter?: unknown;
  sortKey?: unknown;
  sortDirection?: unknown;
}): RegistrationListQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const requestedSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  const pageSize = (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(requestedSize)
    ? requestedSize
    : DEFAULT_PAGE_SIZE;
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const driveId =
    typeof input.driveId === "string" && input.driveId.length > 0 ? input.driveId.trim() : undefined;
  const filterValue = typeof input.filter === "string" ? input.filter : "ALL";
  const filter: RegistrationListFilter =
    filterValue === "REGISTERED" || filterValue === "NOT_INTERESTED" || filterValue === "ALL"
      ? filterValue
      : "ALL";
  const sortKey = typeof input.sortKey === "string" ? input.sortKey.trim() : "";
  const sortDirection: "asc" | "desc" | null =
    input.sortDirection === "asc" || input.sortDirection === "desc" ? input.sortDirection : null;
  const sort: IssmDataTableSortState =
    (REGISTRATION_SORT_COLUMNS as readonly string[]).includes(sortKey) && sortDirection
      ? { key: sortKey, direction: sortDirection }
      : null;
  return {
    page,
    pageSize,
    search,
    driveId,
    filter,
    sort,
    orderColumn: sort ? (sort.key as RegistrationOrderColumn) : "responded_at",
    ascending: sort ? sort.direction === "asc" : false,
  };
}

export function registrationListOffset(query: RegistrationListQuery) {
  return (query.page - 1) * query.pageSize;
}
