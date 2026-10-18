"use client";

import { cn } from "@/lib/utils";

export type SortDirection = "asc" | "desc" | null;

type TableSortHeaderProps = {
  label: string;
  /** Current sort key without direction prefix (e.g. "created_at"). */
  sortKey: string;
  /** Active sort from URL, e.g. "created_at" or "-created_at". */
  activeSort: string | null;
  onSort: (nextSort: string) => void;
  className?: string;
};

export function parseSortParam(raw: string | null | undefined): {
  key: string;
  direction: SortDirection;
} {
  if (!raw) return { key: "", direction: null };
  if (raw.startsWith("-")) return { key: raw.slice(1), direction: "desc" };
  return { key: raw, direction: "asc" };
}

export function nextSortParam(sortKey: string, activeSort: string | null): string {
  const { key, direction } = parseSortParam(activeSort);
  if (key !== sortKey || direction === null) return sortKey;
  if (direction === "asc") return `-${sortKey}`;
  return "";
}

/**
 * Accessible sortable column header with asc/desc/clear cycle.
 */
export function TableSortHeader({
  label,
  sortKey,
  activeSort,
  onSort,
  className,
}: TableSortHeaderProps) {
  const { key, direction } = parseSortParam(activeSort);
  const active = key === sortKey && direction !== null;
  const ariaSort =
    !active ? "none" : direction === "asc" ? "ascending" : "descending";

  return (
    <span className={cn("inline-flex max-w-full", className)}>
      <button
        type="button"
        className={cn(
          "inline-flex max-w-full items-center gap-1 rounded px-0.5 py-0.5 text-left text-xs font-semibold uppercase tracking-wide focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--issm-brand)]",
          active
            ? "text-[var(--issm-brand-dark)]"
            : "text-muted-foreground hover:text-[var(--issm-ink)]",
        )}
        aria-pressed={active}
        onClick={() => onSort(nextSortParam(sortKey, activeSort))}
      >
        <span className="truncate">{label}</span>
        <span aria-hidden className="tabular-nums text-[10px]">
          {active ? (direction === "asc" ? "↑" : "↓") : "↕"}
        </span>
        <span className="sr-only">
          {active
            ? `Sorted ${ariaSort}. Activate to change.`
            : "Not sorted. Activate to sort ascending."}
        </span>
      </button>
    </span>
  );
}
