"use client";

import { useMemo, useState } from "react";
import { AdmissionsField, admissionsControlClassName } from "@/components/admissions/ui/field";
import { cn } from "@/lib/utils";
import type { AdmissionsFilterOption } from "./filter-select";

/**
 * Searchable single-select for long option lists (employees, programmes).
 * Filters the visible option list client-side; does not fetch unauthorized data.
 */
export function AdmissionsFilterSearchableSelect({
  id,
  label,
  value,
  onChange,
  options,
  placeholder = "All",
  emptyValue = "",
  includeEmptyOption = true,
  searchPlaceholder = "Search…",
  help,
  error,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: AdmissionsFilterOption[];
  placeholder?: string;
  emptyValue?: string;
  includeEmptyOption?: boolean;
  searchPlaceholder?: string;
  help?: string;
  error?: string;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((option) => option.label.toLowerCase().includes(q));
  }, [options, query]);

  return (
    <AdmissionsField id={id} label={label} help={help} error={error} className={className}>
      <div className="space-y-1.5">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={searchPlaceholder}
          className={cn(admissionsControlClassName, "h-9")}
          aria-label={`Search ${label}`}
        />
        <select
          id={id}
          className={cn(admissionsControlClassName)}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          size={Math.min(6, Math.max(3, filtered.length + 1))}
        >
          {includeEmptyOption ? <option value={emptyValue}>{placeholder}</option> : null}
          {filtered.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>
        {filtered.length === 0 ? (
          <p className="m-0 text-[12px] text-[var(--issm-muted)]">No matches.</p>
        ) : null}
      </div>
    </AdmissionsField>
  );
}
