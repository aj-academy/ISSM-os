/**
 * Shared DataTable configuration and client-side row windowing.
 * Initialize with a stable table id so each list can opt in independently.
 *
 * Page-size options align with Admissions DataTablePagination / lib/pagination
 * (default 25, max 100) and include 10/20 for denser operational desks.
 */

import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";

export const ISSM_DATA_TABLE_PAGE_SIZES = [10, 20, 25, 50, 100] as const;

export type IssmDataTablePageSize = (typeof ISSM_DATA_TABLE_PAGE_SIZES)[number];

export type IssmDataTableSortDirection = "asc" | "desc";

export type IssmDataTableSortState = {
  key: string;
  direction: IssmDataTableSortDirection;
} | null;

export type IssmDataTableConfig = {
  tableId: string;
  pageSize: IssmDataTablePageSize;
  pageSizeOptions: readonly IssmDataTablePageSize[];
  searchPlaceholder: string;
};

export type IssmDataTableColumn<T> = {
  key: string;
  label: string;
  sortable?: boolean;
  /** Plain text used for search and default sorting. */
  getValue: (row: T) => string;
  className?: string;
};

const REGISTRY = new Map<string, IssmDataTableConfig>();

const DEFAULT_ISSM_PAGE_SIZE = (
  (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(DEFAULT_PAGE_SIZE)
    ? DEFAULT_PAGE_SIZE
    : 25
) as IssmDataTablePageSize;

function resolvePageSize(
  value: number | undefined,
  fallback: IssmDataTablePageSize,
): IssmDataTablePageSize {
  if (value != null && (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(value)) {
    return value as IssmDataTablePageSize;
  }
  return fallback;
}

export function normalizeIssmDataTablePageSize(value: unknown): IssmDataTablePageSize {
  const parsed = typeof value === "number" ? value : Number(value);
  return resolvePageSize(Number.isFinite(parsed) ? parsed : undefined, DEFAULT_ISSM_PAGE_SIZE);
}

type IssmDataTableInitOverrides = {
  pageSize?: number;
  pageSizeOptions?: readonly number[];
  searchPlaceholder?: string;
};

/**
 * Register / return DataTable defaults for a table id.
 * Default page size matches Admissions (25) with options 10, 20, 25, 50, 100.
 */
export function initializeIssmDataTable(
  tableId: string,
  overrides?: IssmDataTableInitOverrides,
): IssmDataTableConfig {
  const id = tableId.trim();
  if (!id) {
    throw new Error("initializeIssmDataTable requires a non-empty table id.");
  }

  const pageSizeOptions = (
    overrides?.pageSizeOptions?.length
      ? overrides.pageSizeOptions.filter(
          (size) =>
            (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(size) &&
            size <= MAX_PAGE_SIZE,
        )
      : ISSM_DATA_TABLE_PAGE_SIZES
  ) as readonly IssmDataTablePageSize[];

  const config: IssmDataTableConfig = {
    tableId: id,
    pageSize: resolvePageSize(overrides?.pageSize, DEFAULT_ISSM_PAGE_SIZE),
    pageSizeOptions: pageSizeOptions.length ? pageSizeOptions : ISSM_DATA_TABLE_PAGE_SIZES,
    searchPlaceholder: overrides?.searchPlaceholder?.trim() || "Search…",
  };

  REGISTRY.set(id, config);
  return config;
}

export function getIssmDataTableConfig(tableId: string): IssmDataTableConfig | null {
  return REGISTRY.get(tableId.trim()) ?? null;
}

export function toggleIssmDataTableSort(
  current: IssmDataTableSortState,
  key: string,
): IssmDataTableSortState {
  if (!current || current.key !== key) return { key, direction: "asc" };
  if (current.direction === "asc") return { key, direction: "desc" };
  return null;
}

export function filterAndSortIssmDataTableRows<T>(
  rows: readonly T[],
  columns: readonly IssmDataTableColumn<T>[],
  search: string,
  sort: IssmDataTableSortState,
): T[] {
  const needle = search.trim().toLowerCase();
  const searchable = columns.filter((column) => column.sortable !== false);

  let next = rows.slice();
  if (needle) {
    next = next.filter((row) =>
      searchable.some((column) => column.getValue(row).toLowerCase().includes(needle)),
    );
  }

  if (sort) {
    if (sort.key === "__sno") {
      if (sort.direction === "desc") next.reverse();
    } else {
      const column = columns.find((item) => item.key === sort.key && item.sortable !== false);
      if (column) {
        const direction = sort.direction === "asc" ? 1 : -1;
        next.sort((a, b) => {
          const left = column.getValue(a);
          const right = column.getValue(b);
          return (
            left.localeCompare(right, undefined, { sensitivity: "base", numeric: true }) * direction
          );
        });
      }
    }
  }

  return next;
}

export function paginateIssmDataTableRows<T>(
  rows: readonly T[],
  page: number,
  pageSize: number,
): {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  from: number;
  to: number;
  items: T[];
} {
  const safeSize = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(pageSize) || 1));
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize) || 1);
  const safePage = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const start = (safePage - 1) * safeSize;
  const items = rows.slice(start, start + safeSize);
  return {
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages,
    from: total === 0 ? 0 : start + 1,
    to: total === 0 ? 0 : start + items.length,
    items,
  };
}
