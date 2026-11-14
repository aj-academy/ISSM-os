"use client";

import { useMemo, useState } from "react";
import { AdmissionsField, admissionsControlClassName } from "@/components/admissions/ui/field";
import { cn } from "@/lib/utils";
import type { AdmissionsFilterOption } from "./filter-select";

/**
 * Searchable multi-select for authorized employee/option lists.
 * Only presents options supplied by the parent (institution-scoped).
 */
export function AdmissionsFilterMultiSelect({
  id,
  label,
  values,
  onChange,
  options,
  searchPlaceholder = "Search…",
  help,
  error,
  className,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  options: AdmissionsFilterOption[];
  searchPlaceholder?: string;
  help?: string;
  error?: string;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const selected = useMemo(() => new Set(values), [values]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((option) => option.label.toLowerCase().includes(q));
  }, [options, query]);

  function toggle(value: string) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange(Array.from(next));
  }

  return (
    <AdmissionsField
      id={id}
      label={`${label}${values.length ? ` (${values.length})` : ""}`}
      help={help}
      error={error}
      className={className}
    >
      <div className="space-y-1.5">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={searchPlaceholder}
          className={cn(admissionsControlClassName, "h-9")}
          aria-label={`Search ${label}`}
        />
        <ul
          className="m-0 max-h-40 list-none space-y-1 overflow-y-auto rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white p-2"
          role="group"
          aria-labelledby={id}
        >
          {filtered.map((option) => {
            const checked = selected.has(option.value);
            return (
              <li key={option.value}>
                <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-1.5 text-[13px] text-[var(--issm-ink)] hover:bg-[var(--issm-surface-muted)]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--issm-brand)]"
                    checked={checked}
                    disabled={option.disabled}
                    onChange={() => toggle(option.value)}
                  />
                  <span className="issm-adm-truncate-name">{option.label}</span>
                </label>
              </li>
            );
          })}
          {filtered.length === 0 ? (
            <li className="px-1.5 py-2 text-[12px] text-[var(--issm-muted)]">No matches.</li>
          ) : null}
        </ul>
        {values.length > 0 ? (
          <button
            type="button"
            className="issm-adm-focus-ring text-[12px] font-semibold text-[var(--issm-navy)] underline"
            onClick={() => onChange([])}
          >
            Clear selection
          </button>
        ) : null}
      </div>
    </AdmissionsField>
  );
}
