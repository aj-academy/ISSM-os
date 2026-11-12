import type { IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { ISSM_DATA_TABLE_PAGE_SIZES } from "@/lib/datatable/initialize-datatable";
import { DEFAULT_PAGE_SIZE, parseListQuery, type ListQuery } from "@/lib/pagination";

const COMPANY_SORT_COLUMNS = ["company_name", "company_code", "industry", "status"] as const;

export type PlacementCompanyOrderColumn =
  | (typeof COMPANY_SORT_COLUMNS)[number]
  | "updated_at";

export type PlacementCompanyDirectoryQuery = ListQuery & {
  sort: IssmDataTableSortState;
  orderColumn: PlacementCompanyOrderColumn;
  ascending: boolean;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export function parsePlacementCompanyDirectoryQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  status?: unknown;
  sortKey?: unknown;
  sortDirection?: unknown;
}): PlacementCompanyDirectoryQuery {
  const list = parseListQuery(input);
  const pageSize = (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(list.pageSize)
    ? list.pageSize
    : DEFAULT_PAGE_SIZE;
  const sortKey = typeof input.sortKey === "string" ? input.sortKey.trim() : "";
  const sortDirection: "asc" | "desc" | null =
    input.sortDirection === "asc" || input.sortDirection === "desc" ? input.sortDirection : null;
  const sortAllowed = (COMPANY_SORT_COLUMNS as readonly string[]).includes(sortKey);
  const sort: IssmDataTableSortState =
    sortAllowed && sortDirection ? { key: sortKey, direction: sortDirection } : null;
  return {
    ...list,
    pageSize,
    sort,
    orderColumn: sort ? (sort.key as PlacementCompanyOrderColumn) : "updated_at",
    ascending: sort ? sort.direction === "asc" : false,
  };
}

export function placementCompanyDirectoryParams(
  params: Record<string, string | string[] | undefined>,
): PlacementCompanyDirectoryQuery {
  return parsePlacementCompanyDirectoryQuery({
    page: first(params.page),
    pageSize: first(params.pageSize),
    search: first(params.search),
    status: first(params.status),
    sortKey: first(params.sortKey),
    sortDirection: first(params.sortDirection),
  });
}
