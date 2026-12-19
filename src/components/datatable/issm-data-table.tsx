"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssmLoader } from "@/components/ux/issm-loader";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import {
  filterAndSortIssmDataTableRows,
  initializeIssmDataTable,
  ISSM_DATA_TABLE_PAGE_SIZES,
  paginateIssmDataTableRows,
  toggleIssmDataTableSort,
  type IssmDataTableColumn,
  type IssmDataTablePageSize,
  type IssmDataTableSortState,
} from "@/lib/datatable/initialize-datatable";
import {
  buildIssmServerPageMeta,
  resolveIssmServerPaginationControls,
} from "@/lib/datatable/server-page";
import {
  readTablePageSizePreference,
  writeTablePageSizePreference,
} from "@/lib/ui/table-preferences";

type IssmDataTableMode = "client" | "server";

type IssmDataTableProps<T> = {
  /** Stable DOM id used by initializeIssmDataTable(tableId). */
  tableId: string;
  rows: readonly T[];
  columns: readonly IssmDataTableColumn<T>[];
  /** Render data cells only. SNo is injected by the table shell. */
  renderRow: (row: T) => ReactNode;
  getRowKey: (row: T) => string;
  /**
   * Optional leading column rendered before the injected SNO
   * (e.g. Lead Desk row selection checkbox).
   */
  leadingBeforeSno?: {
    header: ReactNode;
    className?: string;
    cell: (row: T) => ReactNode;
  };
  className?: string;
  tableClassName?: string;
  emptyMessage?: string;
  searchPlaceholder?: string;
  /** Optional controls rendered on the right side of the toolbar (after search). */
  toolbarEnd?: ReactNode;
  /** Defaults to Admissions-aligned DEFAULT_PAGE_SIZE (25). */
  defaultPageSize?: number;
  /** Override shared page-size dropdown options (e.g. Lead Desk 10/20/50/100/200). */
  pageSizeOptions?: readonly number[];
  /**
   * client (default): filter/sort/page the provided rows in the browser.
   * server: `rows` is the current page window; parent owns total/search/sort.
   */
  mode?: IssmDataTableMode;
  /**
   * When mode="server", sort the current page rows in the browser instead of
   * emitting onServerQueryChange (avoids a full RSC reload on header click).
   * Page / pageSize / search still go to the server.
   */
  pageLocalSort?: boolean;
  /**
   * When false, headers render as plain labels (no sort controls / SNO sort).
   * Lead Desk uses this — sorting is not required on that desk.
   */
  columnSort?: boolean;
  /** Required when mode="server". */
  serverTotal?: number;
  /**
   * When mode="server", whether `serverTotal` is an exact filtered count.
   * Defaults to true so the final page strictly disables Next (even when total % pageSize === 0).
   */
  serverTotalExact?: boolean;
  serverPage?: number;
  serverPageSize?: number;
  serverSearch?: string;
  serverSort?: IssmDataTableSortState;
  onServerQueryChange?: (query: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) => void;
  loading?: boolean;
  /**
   * Keep last non-empty rows visible while `loading` (TQ ADT `preserveDataOnLoading`).
   * Default: on for server mode. First paint with no rows still shows the spinner.
   */
  preserveDataOnLoading?: boolean;
  /** Empty copy when a search filter is active and zero rows match. */
  noMatchMessage?: string;
  /** When true (and search non-empty), empty state uses `noMatchMessage`. */
  hasActiveSearch?: boolean;
};

/**
 * Common DataTable shell aligned with Admissions list desks:
 * page-size windowing (not label-only), footer outside the scrollport,
 * sticky headers, and scrollTop reset on page / filter / sort changes.
 * Supports client windowing and server-page datasets during migration.
 */
export function IssmDataTable<T>({
  tableId,
  rows,
  columns,
  renderRow,
  getRowKey,
  leadingBeforeSno,
  className,
  tableClassName,
  emptyMessage = "No records match the current search.",
  searchPlaceholder,
  toolbarEnd,
  defaultPageSize = DEFAULT_PAGE_SIZE,
  pageSizeOptions,
  mode = "client",
  pageLocalSort = false,
  columnSort = true,
  serverTotal = 0,
  serverTotalExact = true,
  serverPage = 1,
  serverPageSize,
  serverSearch = "",
  serverSort = null,
  onServerQueryChange,
  loading = false,
  preserveDataOnLoading,
  noMatchMessage = "No data matched your search.",
  hasActiveSearch = false,
}: IssmDataTableProps<T>) {
  const isServer = mode === "server";
  const usePageLocalSort = isServer && pageLocalSort && columnSort;
  const keepRowsWhileLoading = preserveDataOnLoading ?? isServer;
  const preferredPageSize = useMemo(() => {
    if (isServer && serverPageSize != null) return serverPageSize;
    return readTablePageSizePreference(tableId, defaultPageSize);
  }, [isServer, serverPageSize, tableId, defaultPageSize]);

  const config = useMemo(
    () =>
      initializeIssmDataTable(tableId, {
        pageSize: preferredPageSize,
        searchPlaceholder,
        pageSizeOptions,
      }),
    [tableId, preferredPageSize, searchPlaceholder, pageSizeOptions],
  );

  const [clientSearch, setClientSearch] = useState("");
  const [serverSearchDraft, setServerSearchDraft] = useState(serverSearch);
  const [pageSize, setPageSize] = useState<IssmDataTablePageSize>(config.pageSize);
  const [clientPage, setClientPage] = useState(1);
  const [clientSort, setClientSort] = useState<IssmDataTableSortState>(null);
  const [pageSort, setPageSort] = useState<IssmDataTableSortState>(null);
  const [cachedRows, setCachedRows] = useState<readonly T[]>(rows);
  const [cachedRowsSource, setCachedRowsSource] = useState({
    rows,
    loading,
    keepRowsWhileLoading,
  });
  if (
    rows !== cachedRowsSource.rows ||
    loading !== cachedRowsSource.loading ||
    keepRowsWhileLoading !== cachedRowsSource.keepRowsWhileLoading
  ) {
    setCachedRowsSource({ rows, loading, keepRowsWhileLoading });
    if (rows.length > 0 || !loading || !keepRowsWhileLoading) {
      setCachedRows(rows);
    }
  }
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const sourceRows =
    loading && keepRowsWhileLoading && rows.length === 0 && cachedRows.length > 0
      ? cachedRows
      : rows;
  const showFirstLoadSpinner = loading && sourceRows.length === 0;
  const showRefetchOverlay = loading && sourceRows.length > 0;
  const emptyCopy =
    hasActiveSearch || (isServer ? serverSearchDraft.trim() : clientSearch.trim())
      ? noMatchMessage
      : emptyMessage;

  useEffect(() => {
    setServerSearchDraft((current) => {
      const focused =
        searchInputRef.current != null && document.activeElement === searchInputRef.current;
      if (focused && current !== serverSearch) return current;
      return serverSearch;
    });
  }, [serverSearch]);

  // New server page window → clear local page sort so order matches the fetched rows.
  const pageSortWindowKey = `${usePageLocalSort ? 1 : 0}|${serverPage}|${serverPageSize ?? ""}|${serverSearch}`;
  const [pageSortWindow, setPageSortWindow] = useState(pageSortWindowKey);
  if (usePageLocalSort && pageSortWindowKey !== pageSortWindow) {
    setPageSortWindow(pageSortWindowKey);
    setPageSort(null);
  } else if (!usePageLocalSort && pageSortWindowKey !== pageSortWindow) {
    setPageSortWindow(pageSortWindowKey);
  }

  // Server mode is controlled by parent props; client mode owns local windowing state.
  // Search draft keeps keystrokes visible while the server page is in flight.
  const search = isServer ? serverSearchDraft : clientSearch;
  const page = isServer ? serverPage : clientPage;
  const sort = usePageLocalSort ? pageSort : isServer ? serverSort : clientSort;
  const visiblePageSize: IssmDataTablePageSize =
    isServer &&
    serverPageSize != null &&
    (ISSM_DATA_TABLE_PAGE_SIZES as readonly number[]).includes(serverPageSize)
      ? (serverPageSize as IssmDataTablePageSize)
      : pageSize;

  const prepared = useMemo(() => {
    if (!isServer) {
      return filterAndSortIssmDataTableRows(sourceRows, columns, search, sort, getRowKey);
    }
    if (usePageLocalSort && sort) {
      return filterAndSortIssmDataTableRows(sourceRows, columns, "", sort, getRowKey);
    }
    return sourceRows as T[];
  }, [isServer, usePageLocalSort, sourceRows, columns, search, sort, getRowKey]);

  const windowed = useMemo(() => {
    if (isServer) {
      const meta = buildIssmServerPageMeta(serverTotal, page, visiblePageSize);
      return {
        items: prepared,
        total: meta.total,
        page: meta.page,
        pageSize: meta.pageSize,
        totalPages: meta.totalPages,
        from: meta.from,
        to: meta.to,
      };
    }
    return paginateIssmDataTableRows(prepared, page, pageSize);
  }, [isServer, prepared, page, pageSize, visiblePageSize, serverTotal]);

  // paginateIssmDataTableRows clamps out-of-range page values; use that as the source of truth.
  const safePage = windowed.page;
  const serverNav = isServer
    ? resolveIssmServerPaginationControls({
        safePage,
        totalPages: windowed.totalPages,
        rowCount: rows.length,
        pageSize: visiblePageSize,
        totalExact: serverTotalExact,
        loading,
      })
    : null;
  const serverHasMore = serverNav?.serverHasMore ?? false;
  const canGoPrev = isServer ? (serverNav?.canGoPrev ?? false) : safePage > 1;
  const canGoNext = isServer ? (serverNav?.canGoNext ?? false) : safePage < windowed.totalPages;
  const nextPageTarget = isServer
    ? (serverNav?.nextPageTarget ?? Math.min(windowed.totalPages, safePage + 1))
    : Math.min(windowed.totalPages, safePage + 1);

  // Reset table (and Users content) scroll when the visible page window changes.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    el.scrollLeft = 0;
    // Users / Access: vertical owner is `.issm-content` (Admissions Data UX).
    if (el.closest(".issm-users-directory") || el.closest(".issm-placements-directory")) {
      const content = el.closest(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = 0;
    }
  }, [safePage, visiblePageSize, search, sort, prepared.length]);

  // Users directory: forward vertical wheel to `.issm-content` so the pointer over the
  // table never traps scrolling in a non-Y (or empty-Y) nested scrollport.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !(el.closest(".issm-users-directory") || el.closest(".issm-placements-directory"))) return;

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return; // allow pinch-zoom
      if (Math.abs(event.deltaY) < Math.abs(event.deltaX)) return; // keep native H scroll
      const content = el.closest(".issm-content") as HTMLElement | null;
      if (!content) return;
      const tableCanY = el.scrollHeight > el.clientHeight + 1;
      if (tableCanY) return;
      const maxTop = content.scrollHeight - content.clientHeight;
      if (maxTop <= 0) return;
      const next = Math.min(maxTop, Math.max(0, content.scrollTop + event.deltaY));
      if (next === content.scrollTop) return;
      content.scrollTop = next;
      event.preventDefault();
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  function emitServerQuery(next: {
    page: number;
    pageSize: number;
    search: string;
    sort: IssmDataTableSortState;
  }) {
    onServerQueryChange?.(next);
  }

  /** Sort sent to the server — never the page-local sort state. */
  const serverEmitSort = usePageLocalSort ? serverSort : sort;

  function onSearchChange(value: string) {
    if (isServer) {
      setServerSearchDraft(value);
      emitServerQuery({
        page: 1,
        pageSize: visiblePageSize,
        search: value,
        sort: serverEmitSort,
      });
      return;
    }
    setClientSearch(value);
    setClientPage(1);
  }

  function onPageSizeChange(value: number) {
    const nextSize = value as IssmDataTablePageSize;
    setPageSize(nextSize);
    writeTablePageSizePreference(tableId, nextSize);
    if (isServer) {
      emitServerQuery({ page: 1, pageSize: nextSize, search, sort: serverEmitSort });
      return;
    }
    setClientPage(1);
  }

  function onSort(key: string) {
    const nextSort = toggleIssmDataTableSort(sort, key);
    if (usePageLocalSort) {
      setPageSort(nextSort);
      return;
    }
    if (isServer) {
      emitServerQuery({ page: 1, pageSize: visiblePageSize, search, sort: nextSort });
      return;
    }
    setClientSort(nextSort);
    setClientPage(1);
  }

  function goToPage(nextPage: number) {
    if (isServer) {
      if (loading) return;
      const clampedPage = serverTotalExact
        ? Math.min(windowed.totalPages, Math.max(1, nextPage))
        : Math.max(1, nextPage);
      if (clampedPage === safePage) return;
      emitServerQuery({
        page: clampedPage,
        pageSize: visiblePageSize,
        search,
        sort: serverEmitSort,
      });
      return;
    }
    setClientPage(nextPage);
  }

  const colSpan = columns.length + 1 + (leadingBeforeSno ? 1 : 0);

  return (
    <div
      className={cn("issm-datatable bg-[var(--issm-surface)]", className)}
      data-issm-datatable={config.tableId}
      data-issm-datatable-mode={mode}
      data-page={safePage}
      data-page-size={visiblePageSize}
      data-page-row-count={windowed.items.length}
      data-total={windowed.total}
      aria-busy={loading || undefined}
    >
      <div className="issm-datatable__toolbar">
        <select
          aria-label="Rows per page"
          data-testid="issm-datatable-page-size"
          value={visiblePageSize}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
          className="issm-datatable__control"
        >
          {config.pageSizeOptions.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>

        <input
          ref={searchInputRef}
          type="search"
          value={search}
          placeholder={config.searchPlaceholder}
          autoComplete="off"
          aria-label="Search"
          aria-controls={config.tableId}
          data-testid="issm-datatable-search"
          className="issm-datatable__control issm-datatable__search"
          onChange={(event) => onSearchChange(event.target.value)}
        />
        {toolbarEnd ? (
          <div className="issm-datatable__toolbar-end ml-0 flex shrink-0 items-center gap-2">
            {toolbarEnd}
          </div>
        ) : null}
      </div>

      <div
        ref={scrollRef}
        className={cn(
          "issm-datatable__scroll",
          showRefetchOverlay && "is-refetching",
        )}
        data-testid="issm-datatable-scroll"
      >
        {showRefetchOverlay ? (
          <div
            className="issm-datatable__refetch-overlay"
            data-testid="issm-datatable-refetch"
            aria-hidden
          />
        ) : null}
        <table
          id={config.tableId}
          className={cn("issm-datatable__table", tableClassName)}
        >
          <thead>
            <tr>
              {leadingBeforeSno ? (
                <th
                  scope="col"
                  className={cn("issm-datatable__leading-head", leadingBeforeSno.className)}
                >
                  {leadingBeforeSno.header}
                </th>
              ) : null}
              <th
                scope="col"
                className="issm-datatable__sno-head"
                aria-sort={
                  !columnSort || sort?.key !== "__sno" || !sort
                    ? "none"
                    : sort.direction === "asc"
                      ? "ascending"
                      : "descending"
                }
              >
                {columnSort ? (
                  <button
                    type="button"
                    className={cn(
                      "issm-datatable__sort",
                      sort?.key === "__sno" && "is-active",
                    )}
                    onClick={() => onSort("__sno")}
                  >
                    <span>SNO</span>
                    {sort?.key === "__sno" && sort.direction === "asc" ? (
                      <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    ) : sort?.key === "__sno" && sort.direction === "desc" ? (
                      <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    ) : (
                      <ArrowUpDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    )}
                    <span className="sr-only">
                      {sort?.key === "__sno"
                        ? `Sorted ${sort.direction === "asc" ? "ascending" : "descending"}. Activate to change.`
                        : "Not sorted. Activate to sort ascending."}
                    </span>
                  </button>
                ) : (
                  <span>SNO</span>
                )}
              </th>
              {columns.map((column) => {
                const sortable = columnSort && column.sortable !== false;
                const active = sort?.key === column.key ? sort.direction : null;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(column.className)}
                    aria-sort={
                      !sortable || !active
                        ? "none"
                        : active === "asc"
                          ? "ascending"
                          : "descending"
                    }
                  >
                    {sortable ? (
                      <button
                        type="button"
                        className={cn("issm-datatable__sort", active && "is-active")}
                        onClick={() => onSort(column.key)}
                      >
                        <span>{column.label}</span>
                        {active === "asc" ? (
                          <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        ) : active === "desc" ? (
                          <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        )}
                        <span className="sr-only">
                          {active
                            ? `Sorted ${active === "asc" ? "ascending" : "descending"}. Activate to change.`
                            : "Not sorted. Activate to sort ascending."}
                        </span>
                      </button>
                    ) : (
                      <span>{column.label}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody data-testid="issm-datatable-body">
            {showFirstLoadSpinner ? (
              <tr>
                <td colSpan={colSpan} className="issm-datatable__empty">
                  <IssmLoader
                    variant="section"
                    label="Loading…"
                    className="min-h-0 border-0 bg-transparent px-2 py-3 shadow-none"
                  />
                </td>
              </tr>
            ) : windowed.items.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="issm-datatable__empty">
                  {emptyCopy}
                </td>
              </tr>
            ) : (
              windowed.items.map((row, index) => (
                <tr
                  key={getRowKey(row)}
                  className={index % 2 === 0 ? "is-odd" : "is-even"}
                  data-testid="issm-datatable-row"
                  data-row-key={getRowKey(row)}
                >
                  {leadingBeforeSno ? (
                    <td className={cn("issm-datatable__leading", leadingBeforeSno.className)}>
                      {leadingBeforeSno.cell(row)}
                    </td>
                  ) : null}
                  <td className="issm-datatable__sno">{windowed.from + index}</td>
                  {renderRow(row)}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="issm-datatable__footer" data-testid="issm-datatable-footer">
        <p data-testid="issm-datatable-entries">
          {windowed.total === 0
            ? "Showing 0 entries"
            : `Showing ${windowed.from} to ${windowed.to} of ${windowed.total} entries`}
          {loading ? (
            <span data-testid="issm-datatable-loading" aria-live="polite">
              {" "}
              · Updating…
            </span>
          ) : null}
        </p>
        <div className="issm-datatable__pager">
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-8 w-8 rounded-[2px] bg-white"
            disabled={!canGoPrev}
            aria-label="Previous page"
            data-testid="issm-datatable-prev"
            onClick={() => goToPage(Math.max(1, safePage - 1))}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </Button>
          <span className="issm-datatable__page" data-testid="issm-datatable-page-label">
            Page {safePage}
            {serverHasMore ? "+" : ` of ${windowed.totalPages}`}
          </span>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-8 w-8 rounded-[2px] bg-white"
            disabled={!canGoNext}
            aria-label="Next page"
            data-testid="issm-datatable-next"
            onClick={() => goToPage(nextPageTarget)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
