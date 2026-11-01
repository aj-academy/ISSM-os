"use client";

import { Search, X } from "lucide-react";
import { admissionsControlClassName } from "@/components/admissions/ui/field";
import { cn } from "@/lib/utils";

/**
 * Standardized search field appearance. Parent owns debounce / URL pushdown.
 */
export function AdmissionsFilterSearch({
  id,
  value,
  onChange,
  onClear,
  placeholder = "Search…",
  loading = false,
  className,
  "aria-label": ariaLabel = "Search",
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  placeholder?: string;
  loading?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]"
        aria-hidden
      />
      <input
        id={id}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-busy={loading || undefined}
        className={cn(admissionsControlClassName, "h-9 pl-9 pr-9")}
      />
      {value ? (
        <button
          type="button"
          className="issm-adm-focus-ring absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[var(--issm-muted)] hover:bg-[var(--issm-surface-muted)] hover:text-[var(--issm-ink)]"
          onClick={() => (onClear ? onClear() : onChange(""))}
          aria-label="Clear search"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
