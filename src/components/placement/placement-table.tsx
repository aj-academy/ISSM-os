import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Matches Academics Students / College OS list tables (`.issm-table-wrap` in globals). */
export const PLACEMENT_TABLE_WRAP = "issm-table-wrap scrollbar-hidden";

/** Filter `<select>` height/radius aligned with `Input` (h-10). */
export const PLACEMENT_FILTER_SELECT =
  "h-10 rounded-md border border-input bg-background px-3 text-sm";

export const PLACEMENT_TH = "py-2 pr-3 font-medium";
export const PLACEMENT_TH_LAST = "py-2 font-medium";
export const PLACEMENT_TD = "py-3 pr-3";
export const PLACEMENT_TD_LAST = "py-3";
export const PLACEMENT_TR_HEAD = "border-b border-border text-muted-foreground";
export const PLACEMENT_TR_BODY = "border-b border-border/70";

/**
 * Compact table row action: ~32px height, 12px medium text, 10px horizontal
 * padding. Applied via className on the shared Button (twMerge overrides size).
 */
export const PLACEMENT_ROW_ACTION = "h-8 px-2.5 text-xs font-semibold";

/** Action cell wrapper: consistent 6px gaps, vertical centering, clean wrap. */
export const PLACEMENT_ROW_ACTIONS_CELL = "flex flex-wrap items-center justify-end gap-1.5";

/** Wide operational/report tables keep an explicit min-width for horizontal scroll. */
const PLACEMENT_TABLE_SCROLL_MIN = 1100;

export function PlacementTable({
  children,
  minWidth,
  className,
  unbounded = false,
}: {
  children: ReactNode;
  /** Widths at or above 1100px keep an inner horizontal scrollbar. */
  minWidth?: number;
  className?: string;
  /** Skip viewport-bounded vertical scroll (rare short/embedded tables). */
  unbounded?: boolean;
}) {
  const wide = typeof minWidth === "number" && minWidth >= PLACEMENT_TABLE_SCROLL_MIN;
  return (
    <div
      className={cn(
        PLACEMENT_TABLE_WRAP,
        "min-w-0 max-w-full overflow-x-auto overflow-y-auto",
        unbounded && "issm-table-wrap--unbounded",
        !wide && "[&_table]:min-w-0",
        className,
      )}
      data-issm-table-scroll="placement"
    >
      <table className="w-full" style={wide ? { minWidth } : undefined}>
        {children}
      </table>
    </div>
  );
}

export function PlacementTablePagination({
  total,
  page,
  pageCount,
  prevHref,
  nextHref,
}: {
  total: number;
  page: number;
  pageCount: number;
  prevHref: string;
  nextHref: string;
}) {
  const control =
    "inline-flex h-9 w-9 items-center justify-center rounded-md border border-input text-[var(--issm-navy)] hover:bg-[var(--issm-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <p>
        {total} record{total === 1 ? "" : "s"}
      </p>
      <div className="flex items-center gap-2">
        {page <= 1 ? (
          <span
            className={cn(control, "pointer-events-none opacity-40")}
            aria-disabled="true"
            aria-label="Previous page"
            title="Previous page"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </span>
        ) : (
          <Link href={prevHref} aria-label="Previous page" title="Previous page" className={control}>
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </Link>
        )}
        <span className="min-w-[7rem] text-center text-sm text-[var(--issm-navy)]">
          Page {page} of {pageCount}
        </span>
        {page >= pageCount ? (
          <span
            className={cn(control, "pointer-events-none opacity-40")}
            aria-disabled="true"
            aria-label="Next page"
            title="Next page"
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </span>
        ) : (
          <Link href={nextHref} aria-label="Next page" title="Next page" className={control}>
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
    </div>
  );
}
