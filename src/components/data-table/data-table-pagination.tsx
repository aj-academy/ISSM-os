"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { paginationNavState } from "./pagination-nav-state";

type DataTablePaginationProps = {
  page: number;
  totalPages: number;
  total: number;
  pageSize?: number;
  pending?: boolean;
  /** Callback mode (client router). Required unless getPageHref is set. */
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  /** Link mode (server URL state). When set, Previous/Next use hrefs. */
  getPageHref?: (page: number) => string;
  getPageSizeHref?: (pageSize: number) => string;
  pageSizeOptions?: number[];
  className?: string;
  /** When false, hide pagination if only one page (Link-heavy desks). Default true. */
  alwaysShow?: boolean;
};

export function DataTablePagination({
  page,
  totalPages,
  total,
  pageSize,
  pending = false,
  onPageChange,
  onPageSizeChange,
  getPageHref,
  getPageSizeHref,
  pageSizeOptions = [25, 50, 100],
  className,
  alwaysShow = true,
}: DataTablePaginationProps) {
  const { safeTotalPages, prevDisabled: atFirst, nextDisabled: atLast } =
    paginationNavState(page, totalPages);

  if (!alwaysShow && safeTotalPages <= 1 && total === 0) {
    return null;
  }

  const prevDisabled = pending || atFirst;
  const nextDisabled = pending || atLast;

  const pageSizeControl =
    pageSize != null && (onPageSizeChange || getPageSizeHref) ? (
      <label className="flex items-center gap-1.5 text-muted-foreground">
        <span className="sr-only">Rows per page</span>
        {getPageSizeHref ? (
          <select
            aria-label="Rows per page"
            value={pageSize}
            disabled={pending}
            className="h-8 min-h-8 rounded-md border border-[var(--issm-line)] bg-white px-2 text-sm"
            onChange={(event) => {
              const next = Number(event.target.value);
              if (typeof window !== "undefined") {
                window.location.href = getPageSizeHref(next);
              }
            }}
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size} / page
              </option>
            ))}
          </select>
        ) : (
          <select
            aria-label="Rows per page"
            value={pageSize}
            disabled={pending}
            className="h-8 min-h-8 rounded-md border border-[var(--issm-line)] bg-white px-2 text-sm"
            onChange={(event) => onPageSizeChange?.(Number(event.target.value))}
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size} / page
              </option>
            ))}
          </select>
        )}
      </label>
    ) : null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 text-sm",
        className,
      )}
      data-testid="data-table-pagination"
    >
      <p className="text-muted-foreground">
        Page {page} of {safeTotalPages} · {total} record{total === 1 ? "" : "s"}
        {pending ? " · Updating…" : ""}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {pageSizeControl}
        {getPageHref ? (
          <>
            {prevDisabled ? (
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled
                aria-label="Previous page"
                className="min-h-9 min-w-[7.5rem]"
              >
                ‹ Previous
              </Button>
            ) : (
              <Button
                asChild
                type="button"
                size="compact"
                variant="outline"
                aria-label="Previous page"
                className="min-h-9 min-w-[7.5rem]"
              >
                <Link href={getPageHref(page - 1)}>‹ Previous</Link>
              </Button>
            )}
            {nextDisabled ? (
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled
                aria-label="Next page"
                className="min-h-9 min-w-[6.5rem]"
              >
                Next ›
              </Button>
            ) : (
              <Button
                asChild
                type="button"
                size="compact"
                variant="outline"
                aria-label="Next page"
                className="min-h-9 min-w-[6.5rem]"
              >
                <Link href={getPageHref(page + 1)}>Next ›</Link>
              </Button>
            )}
          </>
        ) : (
          <>
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={prevDisabled}
              aria-label="Previous page"
              className="min-h-9 min-w-[7.5rem]"
              onClick={() => onPageChange?.(page - 1)}
            >
              ‹ Previous
            </Button>
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={nextDisabled}
              aria-label="Next page"
              className="min-h-9 min-w-[6.5rem]"
              onClick={() => onPageChange?.(page + 1)}
            >
              Next ›
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
