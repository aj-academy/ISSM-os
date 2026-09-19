import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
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
export const PLACEMENT_ROW_ACTIONS_CELL = "flex flex-wrap items-center gap-1.5";

export function PlacementTable({
  children,
  minWidth,
  className,
}: {
  children: ReactNode;
  /** Wider operational tables (drives, eligibility) — scroll stays inside the wrap. */
  minWidth?: number;
  className?: string;
}) {
  return (
    <div className={cn(PLACEMENT_TABLE_WRAP, className)}>
      <table style={minWidth ? { minWidth } : undefined}>{children}</table>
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
  return (
    <div className="flex items-center justify-between text-sm text-muted-foreground">
      <p>
        {total} record{total === 1 ? "" : "s"} · page {page} of {pageCount}
      </p>
      <div className="flex gap-2">
        <Button
          asChild
          size="sm"
          variant="outline"
          className={PLACEMENT_ROW_ACTION}
          disabled={page <= 1}
        >
          <Link href={prevHref}>Previous</Link>
        </Button>
        <Button
          asChild
          size="sm"
          variant="outline"
          className={PLACEMENT_ROW_ACTION}
          disabled={page >= pageCount}
        >
          <Link href={nextHref}>Next</Link>
        </Button>
      </div>
    </div>
  );
}
