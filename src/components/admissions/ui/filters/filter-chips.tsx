"use client";

import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export type AdmissionsFilterChip = {
  id: string;
  label: string;
  onRemove?: () => void;
};

/**
 * Compact applied-filter summary. Prefer counting criteria groups, not every option.
 */
export function AdmissionsFilterChips({
  chips,
  countLabel,
  onReset,
  resetLabel = "Reset",
  className,
  maxVisible = 6,
}: {
  chips: AdmissionsFilterChip[];
  countLabel?: string;
  onReset?: () => void;
  resetLabel?: string;
  className?: string;
  maxVisible?: number;
}) {
  if (chips.length === 0) return null;

  const visible = chips.slice(0, maxVisible);
  const overflow = chips.length - visible.length;

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)} role="list" aria-label="Active filters">
      {countLabel ? (
        <span className="text-[12px] font-semibold text-[var(--issm-muted)]">{countLabel}</span>
      ) : null}
      {visible.map((chip) => (
        <span
          key={chip.id}
          role="listitem"
          className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--issm-line)] bg-white px-2.5 py-1 text-[12px] font-medium text-[var(--issm-ink)]"
        >
          <span className="issm-adm-truncate-name">{chip.label}</span>
          {chip.onRemove ? (
            <button
              type="button"
              className="issm-adm-focus-ring inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--issm-muted)] hover:bg-[var(--issm-surface-muted)] hover:text-[var(--issm-ink)]"
              onClick={chip.onRemove}
              aria-label={`Remove ${chip.label}`}
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          ) : null}
        </span>
      ))}
      {overflow > 0 ? (
        <span className="text-[12px] font-medium text-[var(--issm-muted)]">+{overflow} more</span>
      ) : null}
      {onReset ? (
        <button
          type="button"
          className="issm-adm-focus-ring text-[12px] font-semibold text-[var(--issm-navy)] underline"
          onClick={onReset}
        >
          {resetLabel}
        </button>
      ) : null}
    </div>
  );
}
