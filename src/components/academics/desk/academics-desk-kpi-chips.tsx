"use client";

import { cn } from "@/lib/utils";

/** Match Admissions Lead Desk queue chips: brand-soft bg + brand-dark text. */
const badgeFilledPink =
  "border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)]";
const badgeActivePink =
  "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)] ring-2 ring-[var(--issm-brand)]/25 ring-offset-1";

export type AcademicsDeskKpiChip = {
  key: string;
  label: string;
  value: number | string | null | undefined;
  hint?: string;
  active?: boolean;
};

/**
 * Compact pink KPI counters — exact Lead Desk visual pattern.
 * Do not invent expensive counts; pass `unavailable` when totals are provisional.
 */
export function AcademicsDeskKpiChips({
  items,
  unavailable = false,
  ariaLabel = "Summary counts",
  className,
}: {
  items: readonly AcademicsDeskKpiChip[];
  unavailable?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-wrap items-center justify-start gap-1.5", className)}
      data-testid="academics-desk-kpi-chips"
      aria-label={ariaLabel}
    >
      {items.map((chip) => {
        const display =
          unavailable || chip.value === null || chip.value === undefined
            ? "—"
            : chip.value;
        return (
          <span
            key={chip.key}
            title={chip.hint}
            className={cn(
              "inline-flex cursor-default items-center gap-1.5 rounded-[2px] border px-2 py-1 text-[11px] font-semibold",
              chip.active ? badgeActivePink : badgeFilledPink,
            )}
          >
            <span>{chip.label}</span>
            <span className="tabular-nums">{display}</span>
          </span>
        );
      })}
    </div>
  );
}
