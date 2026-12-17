"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { AdmissionsField } from "@/components/admissions/ui/field";
import { cn } from "@/lib/utils";
import type { AdmissionsFilterOption } from "./filter-select";

/** Searchable single-select without native multi-row select controls. */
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
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return q
      ? options.filter((option) => option.label.toLocaleLowerCase().includes(q))
      : options;
  }, [options, query]);
  const selectedLabel = options.find((option) => option.value === value)?.label;

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    function closeOutside(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function choose(next: string) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <AdmissionsField id={id} label={label} help={help} error={error} className={className}>
      <div ref={rootRef} className="relative">
        <button
          type="button"
          id={id}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          onClick={() => setOpen((current) => !current)}
          className="issm-adm-focus-ring flex min-h-10 w-full items-center justify-between gap-3 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white px-3 py-2 text-left text-sm text-[var(--issm-ink)] hover:border-[var(--issm-navy)]"
        >
          <span className={cn("min-w-0 whitespace-normal break-words", !selectedLabel && "text-[var(--issm-muted)]")}>
            {selectedLabel ?? placeholder}
          </span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-[var(--issm-muted)] transition-transform", open && "rotate-180")} aria-hidden />
        </button>

        {open ? (
          <div
            id={`${id}-options`}
            className="absolute inset-x-0 top-full z-[95] mt-1 overflow-hidden rounded-lg border border-[var(--issm-line)] bg-white shadow-lg"
          >
            <div className="border-b border-[var(--issm-line)] p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--issm-muted)]" aria-hidden />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={searchPlaceholder}
                  className="h-10 w-full rounded-md border border-[var(--issm-line)] bg-white py-2 pl-9 pr-3 text-sm text-[var(--issm-ink)] outline-none focus:border-[var(--issm-navy)] focus:ring-2 focus:ring-[var(--issm-navy)]/15"
                  aria-label={`Search ${label}`}
                />
              </div>
            </div>
            <div role="listbox" aria-label={`${label} options`} className="max-h-56 overflow-y-auto p-1.5">
              {includeEmptyOption ? (
                <button
                  type="button"
                  role="option"
                  aria-selected={value === emptyValue}
                  onClick={() => choose(emptyValue)}
                  className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm text-[var(--issm-ink)] hover:bg-[var(--issm-surface-muted)]"
                >
                  <span>{placeholder}</span>
                  {value === emptyValue ? <Check className="h-4 w-4 text-[var(--issm-navy)]" aria-hidden /> : null}
                </button>
              ) : null}
              {filtered.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={value === option.value}
                  disabled={option.disabled}
                  onClick={() => choose(option.value)}
                  className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm text-[var(--issm-ink)] hover:bg-[var(--issm-surface-muted)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="min-w-0 whitespace-normal break-words leading-5">{option.label}</span>
                  {value === option.value ? <Check className="h-4 w-4 shrink-0 text-[var(--issm-navy)]" aria-hidden /> : null}
                </button>
              ))}
              {filtered.length === 0 ? (
                <p className="m-0 px-2.5 py-3 text-sm text-[var(--issm-muted)]">No matching options.</p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </AdmissionsField>
  );
}
