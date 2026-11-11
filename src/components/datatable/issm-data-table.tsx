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
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { cn } from "@/lib/utils";
import {
  filterAndSortIssmDataTableRows,
  initializeIssmDataTable,
  paginateIssmDataTableRows,
  toggleIssmDataTableSort,
  type IssmDataTableColumn,
  type IssmDataTablePageSize,
  type IssmDataTableSortState,
} from "@/lib/datatable/initialize-datatable";

type IssmDataTableProps<T> = {
  /** Stable DOM id used by initializeIssmDataTable(tableId). */
  tableId: string;
  rows: readonly T[];
  columns: readonly IssmDataTableColumn<T>[];
  /** Render data cells only. SNo is injected by the table shell. */
  renderRow: (row: T) => ReactNode;
  getRowKey: (row: T) => string;
  className?: string;
  tableClassName?: string;
  emptyMessage?: string;
  /** Defaults to Admissions-aligned DEFAULT_PAGE_SIZE (25). */
  defaultPageSize?: number;
};

/**
 * Common client DataTable shell aligned with Admissions list desks:
 * page-size windowing (not label-only), footer outside the scrollport,
 * sticky headers, and scrollTop reset on page / filter / sort changes.
 */
export function IssmDataTable<T>({
  tableId,
  rows,
  columns,
  renderRow,
  getRowKey,
  className,
  tableClassName,
  emptyMessage = "No records match the current search.",
  defaultPageSize = DEFAULT_PAGE_SIZE,
}: IssmDataTableProps<T>) {
  const config = useMemo(
    () => initializeIssmDataTable(tableId, { pageSize: defaultPageSize }),
    [tableId, defaultPageSize],
  );

  const [search, setSearch] = useState("");
  const [pageSize, setPageSize] = useState<IssmDataTablePageSize>(config.pageSize);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<IssmDataTableSortState>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const prepared = useMemo(
    () => filterAndSortIssmDataTableRows(rows, columns, search, sort),
    [rows, columns, search, sort],
  );

  const windowed = useMemo(
    () => paginateIssmDataTableRows(prepared, page, pageSize),
    [prepared, page, pageSize],
  );

  // paginateIssmDataTableRows clamps out-of-range page values; use that as the source of truth.
  const safePage = windowed.page;

  // Reset table (and Users content) scroll when the visible page window changes.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    el.scrollLeft = 0;
    // Users / Access: vertical owner is `.issm-content` (Admissions Data UX).
    if (el.closest(".issm-users-directory")) {
      const content = el.closest(".issm-content") as HTMLElement | null;
      if (content) content.scrollTop = 0;
    }
  }, [safePage, pageSize, search, sort, prepared.length]);

  // Users directory: forward vertical wheel to `.issm-content` so the pointer over the
  // table never traps scrolling in a non-Y (or empty-Y) nested scrollport.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !el.closest(".issm-users-directory")) return;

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

  function onSearchChange(value: string) {
    setSearch(value);
    setPage(1);
  }

  function onPageSizeChange(value: number) {
    setPageSize(value as IssmDataTablePageSize);
    setPage(1);
  }

  function onSort(key: string) {
    setSort((current) => toggleIssmDataTableSort(current, key));
    setPage(1);
  }

  const colSpan = columns.length + 1;

  return (
    <div
      className={cn("issm-datatable bg-[var(--issm-surface)]", className)}
      data-issm-datatable={config.tableId}
      data-page={safePage}
      data-page-size={pageSize}
      data-page-row-count={windowed.items.length}
      data-total={windowed.total}
    >
      <div className="issm-datatable__toolbar">
        <select
          aria-label="Rows per page"
          data-testid="issm-datatable-page-size"
          value={pageSize}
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
      </div>

      <div
        ref={scrollRef}
        className="issm-datatable__scroll"
        data-testid="issm-datatable-scroll"
      >
        <table
          id={config.tableId}
          className={cn("issm-datatable__table", tableClassName)}
        >
          <thead>
            <tr>
              <th
                scope="col"
                className="issm-datatable__sno-head"
                aria-sort={
                  sort?.key !== "__sno" || !sort
                    ? "none"
                    : sort.direction === "asc"
                      ? "ascending"
                      : "descending"
                }
              >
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
              </th>
              {columns.map((column) => {
                const sortable = column.sortable !== false;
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
            {windowed.items.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="issm-datatable__empty">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              windowed.items.map((row, index) => (
                <tr
                  key={getRowKey(row)}
                  className={index % 2 === 0 ? "is-odd" : "is-even"}
                  data-testid="issm-datatable-row"
                >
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
        </p>
        <div className="issm-datatable__pager">
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-8 w-8 rounded-[2px] bg-white"
            disabled={safePage <= 1}
            aria-label="Previous page"
            data-testid="issm-datatable-prev"
            onClick={() => setPage(Math.max(1, safePage - 1))}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </Button>
          <span className="issm-datatable__page" data-testid="issm-datatable-page-label">
            Page {safePage} of {windowed.totalPages}
          </span>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-8 w-8 rounded-[2px] bg-white"
            disabled={safePage >= windowed.totalPages}
            aria-label="Next page"
            data-testid="issm-datatable-next"
            onClick={() => setPage(Math.min(windowed.totalPages, safePage + 1))}
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
