/**
 * Pure paging contract for the Global Super Admin Users directory.
 * Filters and search run before the page window. Sort is a total order:
 * the requested column, then user id as a unique tie-breaker.
 */

import type { IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { buildIssmServerPageMeta, type IssmServerPageMeta } from "@/lib/datatable/server-page";
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, toPositiveInt } from "@/lib/pagination";
import { isOsModule } from "@/lib/modules/catalog";

export const USERS_DIRECTORY_DATA_CLASSES = ["ALL", "REAL", "TEST", "UNKNOWN"] as const;
export type UsersDirectoryDataClassFilter = (typeof USERS_DIRECTORY_DATA_CLASSES)[number];

export const USERS_DIRECTORY_CAMPUS_SPECIAL = ["ALL", "BOTH", "NONE"] as const;
export type UsersDirectoryCampusSpecialFilter = (typeof USERS_DIRECTORY_CAMPUS_SPECIAL)[number];

const CAMPUS_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseUsersDirectoryCampusFilter(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "ALL";
  const upper = raw.toUpperCase();
  if ((USERS_DIRECTORY_CAMPUS_SPECIAL as readonly string[]).includes(upper)) {
    return upper;
  }
  return CAMPUS_UUID_RE.test(raw) ? raw : "ALL";
}

/** Shared IssmDataTable sizes. 100 matches MAX_PAGE_SIZE and the table control. */
export const USERS_DIRECTORY_PAGE_SIZES = [10, 20, 25, 50, 100] as const;

export const USERS_DIRECTORY_MAX_PAGE_SIZE = 100;

/** Columns PostgREST can filter without loading the directory. */
export const USERS_DIRECTORY_SEARCH_COLUMNS = ["full_name", "email", "phone", "status"] as const;

export const USERS_DIRECTORY_SORT_KEYS = ["full_name", "email", "status", "__sno"] as const;

const USERS_DIRECTORY_STATUSES = ["ALL", "ACTIVE", "INACTIVE", "SUSPENDED"] as const;

export type UsersDirectorySortKey = (typeof USERS_DIRECTORY_SORT_KEYS)[number];

export type UsersDirectoryQuery = {
  page: number;
  pageSize: number;
  search: string;
  sort: IssmDataTableSortState;
  status: string;
  module: string;
  role: string;
  campus: string;
  dataClass: UsersDirectoryDataClassFilter;
};

export type UsersDirectorySortRow = {
  id: string;
  full_name: string;
  email: string;
  status: string;
};

export type UsersDirectoryFixtureRow = UsersDirectorySortRow & {
  phone: string | null;
  institution_id: string;
  module_access: readonly string[];
  platform_roles: readonly string[];
  admissions_roles: readonly string[];
  module_roles: readonly { module: string; role: string }[];
  campus_ids?: readonly string[];
  data_class?: string | null;
};

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function normalizeUsersDirectoryPageSize(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if ((USERS_DIRECTORY_PAGE_SIZES as readonly number[]).includes(parsed)) return parsed;
  return DEFAULT_PAGE_SIZE;
}

export function parseUsersDirectoryQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  sortKey?: unknown;
  sortDirection?: unknown;
  status?: unknown;
  module?: unknown;
  role?: unknown;
  campus?: unknown;
  dataClass?: unknown;
}): UsersDirectoryQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const pageSize = normalizeUsersDirectoryPageSize(input.pageSize);
  const search = text(input.search);
  const sortKey = text(input.sortKey);
  const sortDirection =
    input.sortDirection === "asc" || input.sortDirection === "desc" ? input.sortDirection : null;
  const sortAllowed = (USERS_DIRECTORY_SORT_KEYS as readonly string[]).includes(sortKey);
  const statusToken = text(input.status).toUpperCase() || "ALL";
  const status = (USERS_DIRECTORY_STATUSES as readonly string[]).includes(statusToken)
    ? statusToken
    : "ALL";
  const moduleToken = text(input.module).toUpperCase() || "ALL";
  const moduleCode = moduleToken === "ALL" || isOsModule(moduleToken) ? moduleToken : "ALL";
  const role = text(input.role) || "ALL";
  const campus = parseUsersDirectoryCampusFilter(input.campus);
  const dataClassToken = text(input.dataClass).toUpperCase() || "ALL";
  const dataClass = (USERS_DIRECTORY_DATA_CLASSES as readonly string[]).includes(dataClassToken)
    ? (dataClassToken as UsersDirectoryDataClassFilter)
    : "ALL";

  return {
    page,
    pageSize,
    search,
    sort: sortAllowed && sortDirection ? { key: sortKey, direction: sortDirection } : null,
    status,
    module: moduleCode,
    role,
    campus,
    dataClass,
  };
}

/** Digit pad shared with public.users_directory_sort_key. */
export const USERS_DIRECTORY_SORT_PAD = 12;

/**
 * Case-insensitive natural key. "User 2" sorts before "User 10".
 * Null and empty values share one key. The SQL function uses the same pad.
 */
export function usersDirectorySortKey(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/\d+/g, (digits) => digits.padStart(USERS_DIRECTORY_SORT_PAD, "0"));
}

/** SQL order for user-table columns. SNO follows the default name order. */
export function usersDirectoryOrderColumns(sort: IssmDataTableSortState): {
  column: "full_name" | "email" | "status";
  ascending: boolean;
} {
  const ascending = sort?.direction !== "desc";
  if (sort?.key === "email") return { column: "email", ascending };
  if (sort?.key === "status") return { column: "status", ascending };
  return { column: "full_name", ascending };
}

/**
 * Natural order shared by the directory page function and in-memory selectors.
 * Equal names stay in id order, so adjacent pages cannot repeat a row.
 */
export function compareUsersDirectoryRows(
  left: UsersDirectorySortRow,
  right: UsersDirectorySortRow,
  sort: IssmDataTableSortState,
): number {
  const order = usersDirectoryOrderColumns(sort);
  const leftKey = usersDirectorySortKey(left[order.column]);
  const rightKey = usersDirectorySortKey(right[order.column]);
  if (leftKey < rightKey) return order.ascending ? -1 : 1;
  if (leftKey > rightKey) return order.ascending ? 1 : -1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

/**
 * Column-then-id order used by the undeployed PostgREST fallback.
 * A deep page must keep this order. Re-sorting that prefix with the natural
 * key drops rows the database did not place in the prefix.
 */
export function compareUsersDirectoryStorageOrder(
  left: UsersDirectorySortRow,
  right: UsersDirectorySortRow,
  sort: IssmDataTableSortState,
): number {
  const order = usersDirectoryOrderColumns(sort);
  const leftValue = left[order.column] ?? "";
  const rightValue = right[order.column] ?? "";
  if (leftValue < rightValue) return order.ascending ? -1 : 1;
  if (leftValue > rightValue) return order.ascending ? 1 : -1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

export function usersDirectoryRowMatchesSearch(
  row: { full_name: string; email: string; phone?: string | null; status: string },
  search: string,
): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [row.full_name, row.email, row.phone ?? "", row.status].join("\n").toLowerCase();
  return haystack.includes(needle);
}

export function selectUsersDirectoryPage<T extends UsersDirectoryFixtureRow>(
  rows: readonly T[],
  input: {
    page?: number;
    pageSize?: number;
    search?: string;
    sort?: IssmDataTableSortState;
    status?: string;
    module?: string;
    role?: string;
    campus?: string;
    dataClass?: string;
    institutionId?: string;
  },
): { items: T[]; meta: IssmServerPageMeta } {
  const query = parseUsersDirectoryQuery({
    page: input.page,
    pageSize: input.pageSize,
    search: input.search,
    sortKey: input.sort?.key,
    sortDirection: input.sort?.direction,
    status: input.status,
    module: input.module,
    role: input.role,
    campus: input.campus,
    dataClass: input.dataClass,
  });
  let next = rows.slice();
  if (input.institutionId) {
    next = next.filter((row) => row.institution_id === input.institutionId);
  }
  if (query.status !== "ALL") next = next.filter((row) => row.status === query.status);
  if (query.campus === "BOTH") {
    next = next.filter((row) => new Set(row.campus_ids ?? []).size >= 2);
  } else if (query.campus === "NONE") {
    next = next.filter((row) => (row.campus_ids ?? []).length === 0);
  } else if (query.campus !== "ALL") {
    next = next.filter((row) => (row.campus_ids ?? []).includes(query.campus));
  }
  if (query.dataClass !== "ALL") {
    next = next.filter(
      (row) => String(row.data_class ?? "UNKNOWN").toUpperCase() === query.dataClass,
    );
  }
  if (query.module !== "ALL") {
    next = next.filter((row) => row.module_access.includes(query.module));
  }
  if (query.role !== "ALL") {
    next = next.filter(
      (row) =>
        row.platform_roles.includes(query.role) ||
        row.admissions_roles.includes(query.role) ||
        row.module_roles.some((item) => item.role === query.role),
    );
  }
  if (query.search) {
    next = next.filter((row) => usersDirectoryRowMatchesSearch(row, query.search));
  }
  next.sort((left, right) => compareUsersDirectoryRows(left, right, query.sort));
  const meta = buildIssmServerPageMeta(next.length, query.page, query.pageSize);
  const start = next.length === 0 ? 0 : meta.from - 1;
  return { items: next.slice(start, start + meta.pageSize), meta };
}

export function canonicalUsersDirectoryQuery(params: URLSearchParams): string {
  return JSON.stringify(
    parseUsersDirectoryQuery({
      page: params.get("page"),
      pageSize: params.get("pageSize"),
      search: params.get("q"),
      sortKey: params.get("sortKey"),
      sortDirection: params.get("sortDirection"),
      status: params.get("status"),
      module: params.get("module"),
      role: params.get("role"),
      campus: params.get("campus"),
      dataClass: params.get("dataClass"),
    }),
  );
}

export function applyUsersDirectoryQueryToSearchParams(
  current: URLSearchParams,
  patch: {
    page?: number;
    pageSize?: number;
    search?: string;
    sort?: IssmDataTableSortState;
    status?: string;
    module?: string;
    role?: string;
    campus?: string;
    dataClass?: string;
    resetPage?: boolean;
  },
): URLSearchParams {
  const next = new URLSearchParams(current.toString());
  if (patch.resetPage || (patch.page != null && patch.page <= 1)) next.delete("page");
  else if (patch.page != null) next.set("page", String(Math.floor(patch.page)));

  if (patch.pageSize != null) {
    const pageSize = normalizeUsersDirectoryPageSize(patch.pageSize);
    if (pageSize === DEFAULT_PAGE_SIZE) next.delete("pageSize");
    else next.set("pageSize", String(pageSize));
  }

  if (patch.search != null) {
    const search = patch.search.trim();
    if (!search) next.delete("q");
    else next.set("q", search);
  }

  if (patch.sort !== undefined) {
    if (!patch.sort) {
      next.delete("sortKey");
      next.delete("sortDirection");
    } else {
      next.set("sortKey", patch.sort.key);
      next.set("sortDirection", patch.sort.direction);
    }
  }

  for (const key of ["status", "module", "role", "campus", "dataClass"] as const) {
    if (patch[key] === undefined) continue;
    const value = patch[key]?.trim() ?? "";
    if (!value || value === "ALL") next.delete(key);
    else next.set(key, value);
  }

  return next;
}
