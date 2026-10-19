"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type DataTablePaginationProps = {
  page: number;
  totalPages: number;
  total: number;
  pageSize?: number;
  pending?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  className?: string;
};

export function DataTablePagination({
  page,
  totalPages,
  total,
  pageSize,
  pending = false,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100],
  className,
}: DataTablePaginationProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 text-sm",
        className,
      )}
      data-testid="data-table-pagination"
    >
      <p className="text-muted-foreground">
        Page {page} of {totalPages} · {total} record{total === 1 ? "" : "s"}
        {pending ? " · Updating…" : ""}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {onPageSizeChange && pageSize != null ? (
          <label className="flex items-center gap-1.5 text-muted-foreground">
            <span className="sr-only">Rows per page</span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              disabled={pending}
              className="h-8 rounded-md border border-[var(--issm-line)] bg-white px-2 text-sm"
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size} / page
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Button
          type="button"
          size="compact"
          variant="outline"
          disabled={pending || page <= 1}
          aria-label="Previous page"
          onClick={() => onPageChange(page - 1)}
        >
          ‹ Previous
        </Button>
        <Button
          type="button"
          size="compact"
          variant="outline"
          disabled={pending || page >= totalPages}
          aria-label="Next page"
          onClick={() => onPageChange(page + 1)}
        >
          Next ›
        </Button>
      </div>
    </div>
  );
}
