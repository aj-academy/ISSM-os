import type { IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";

const ELIGIBILITY_SORT_COLUMNS = ["eligible"] as const;

export type EligibilityResultFilter = "ALL" | "ELIGIBLE" | "NOT_ELIGIBLE";

export type EligibilityOrderColumn = (typeof ELIGIBILITY_SORT_COLUMNS)[number] | "student_id";

export type EligibilityResultQuery = {
  page: number;
  pageSize: number;
  search: string;
  filter: EligibilityResultFilter;
  sort: IssmDataTableSortState;
  orderColumn: EligibilityOrderColumn;
  ascending: boolean;
};

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

export function parseEligibilityResultQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  filter?: unknown;
  sortKey?: unknown;
  sortDirection?: unknown;
}): EligibilityResultQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const requestedSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  const pageSize = (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(requestedSize)
    ? requestedSize
    : DEFAULT_PAGE_SIZE;
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const filterValue = typeof input.filter === "string" ? input.filter : "ALL";
  const filter: EligibilityResultFilter =
    filterValue === "ELIGIBLE" || filterValue === "NOT_ELIGIBLE" || filterValue === "ALL"
      ? filterValue
      : "ALL";
  const sortKey = typeof input.sortKey === "string" ? input.sortKey.trim() : "";
  const sortDirection: "asc" | "desc" | null =
    input.sortDirection === "asc" || input.sortDirection === "desc" ? input.sortDirection : null;
  const sort: IssmDataTableSortState =
    (ELIGIBILITY_SORT_COLUMNS as readonly string[]).includes(sortKey) && sortDirection
      ? { key: sortKey, direction: sortDirection }
      : null;
  return {
    page,
    pageSize,
    search,
    filter,
    sort,
    orderColumn: sort ? "eligible" : "student_id",
    ascending: sort ? sort.direction === "asc" : true,
  };
}

export function eligibilityResultOffset(query: EligibilityResultQuery) {
  return (query.page - 1) * query.pageSize;
}
