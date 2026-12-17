/**
 * Shared server-page contracts for IssmDataTable and module desks.
 * Prefer these over hydrating thousands of rows for client-only windowing.
 */

import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  listOffset,
  toPositiveInt,
} from "@/lib/pagination";
import type { IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";

export type IssmServerPageQuery = {
  page: number;
  pageSize: number;
  search: string;
  sort: IssmDataTableSortState;
};

export type IssmServerPageMeta = {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  from: number;
  to: number;
};

export type IssmServerPageResult<T> = {
  items: readonly T[];
  meta: IssmServerPageMeta;
};

export function parseIssmServerPageQuery(input: {
  page?: unknown;
  pageSize?: unknown;
  search?: unknown;
  sortKey?: unknown;
  sortDirection?: unknown;
}): IssmServerPageQuery {
  const page = toPositiveInt(input.page, DEFAULT_PAGE);
  const pageSize = Math.min(MAX_PAGE_SIZE, toPositiveInt(input.pageSize, DEFAULT_PAGE_SIZE));
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const sortKey = typeof input.sortKey === "string" ? input.sortKey.trim() : "";
  const sortDirection =
    input.sortDirection === "asc" || input.sortDirection === "desc"
      ? input.sortDirection
      : null;

  return {
    page,
    pageSize,
    search,
    sort: sortKey && sortDirection ? { key: sortKey, direction: sortDirection } : null,
  };
}

export function buildIssmServerPageMeta(
  total: number,
  page: number,
  pageSize: number,
): IssmServerPageMeta {
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const safePageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number.isFinite(pageSize) ? Math.floor(pageSize) : DEFAULT_PAGE_SIZE),
  );
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize) || 1);
  const safePage = Math.min(Math.max(1, Number.isFinite(page) ? Math.floor(page) : 1), totalPages);
  const from = safeTotal === 0 ? 0 : (safePage - 1) * safePageSize + 1;
  const to = safeTotal === 0 ? 0 : Math.min(safeTotal, safePage * safePageSize);
  return {
    total: safeTotal,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
    from,
    to,
  };
}

export function issmServerPageOffset(query: Pick<IssmServerPageQuery, "page" | "pageSize">) {
  return listOffset({
    page: query.page,
    pageSize: query.pageSize,
    search: "",
    status: "ALL",
  });
}

export function resolveIssmServerPaginationControls(input: {
  safePage: number;
  totalPages: number;
  rowCount: number;
  pageSize: number;
  totalExact?: boolean;
  loading?: boolean;
}): {
  serverHasMore: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  nextPageTarget: number;
} {
  const totalExact = input.totalExact !== false;
  const loading = Boolean(input.loading);
  const safeTotalPages = Math.max(1, Math.floor(input.totalPages) || 1);
  const safePage = Math.min(Math.max(1, Math.floor(input.safePage) || 1), safeTotalPages);
  const serverHasMore =
    !totalExact &&
    !loading &&
    input.rowCount >= input.pageSize &&
    safePage >= safeTotalPages;
  const canGoPrev = !loading && safePage > 1;
  const canGoNext = !loading && (safePage < safeTotalPages || serverHasMore);
  const nextPageTarget = serverHasMore
    ? safePage + 1
    : Math.min(safeTotalPages, safePage + 1);
  return { serverHasMore, canGoPrev, canGoNext, nextPageTarget };
}
