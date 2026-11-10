"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  defaultPageSize?: number;
};

/**
 * Common client DataTable shell.
 * initializeIssmDataTable(tableId) + striped boxed table, red headers,
 * page-size + search (no visible labels), SNo, entries + pagination.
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
  defaultPageSize = 100,
}: IssmDataTableProps<T>) {
  const config = useMemo(
    () => initializeIssmDataTable(tableId, { pageSize: defaultPageSize }),
    [tableId, defaultPageSize],
  );

  const [search, setSearch] = useState("");
  const [pageSize, setPageSize] = useState<IssmDataTablePageSize>(config.pageSize);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<IssmDataTableSortState>(null);

  const prepared = useMemo(
    () => filterAndSortIssmDataTableRows(rows, columns, search, sort),
    [rows, columns, search, sort],
  );

  const windowed = useMemo(
    () => paginateIssmDataTableRows(prepared, page, pageSize),
    [prepared, page, pageSize],
  );

  // Clamp displayed page when filters/page-size shrink the result set.
  const safePage = windowed.page;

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
    >
      <div className="issm-datatable__toolbar">
        <select
          aria-label="Rows per page"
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
          className="issm-datatable__control issm-datatable__search"
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </div>

      <div className="issm-datatable__scroll">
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
          <tbody>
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
                >
                  <td className="issm-datatable__sno">{windowed.from + index}</td>
                  {renderRow(row)}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="issm-datatable__footer">
        <p>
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
            onClick={() => setPage((current) => Math.max(1, Math.min(current, windowed.totalPages) - 1))}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </Button>
          <span className="issm-datatable__page">
            Page {safePage} of {windowed.totalPages}
          </span>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-8 w-8 rounded-[2px] bg-white"
            disabled={safePage >= windowed.totalPages}
            aria-label="Next page"
            onClick={() =>
              setPage((current) => Math.min(windowed.totalPages, Math.min(current, windowed.totalPages) + 1))
            }
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
