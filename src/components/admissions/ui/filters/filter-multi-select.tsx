"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { AdmissionsField } from "@/components/admissions/ui/field";
import { cn } from "@/lib/utils";
import type { AdmissionsFilterOption } from "./filter-select";

/** Searchable multi-select used by Admissions filter drawers. */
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
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = useMemo(() => new Set(values), [values]);
  const selectedOptions = useMemo(
    () => options.filter((option) => selected.has(option.value)),
    [options, selected],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return q
      ? options.filter((option) => option.label.toLocaleLowerCase().includes(q))
      : options;
  }, [options, query]);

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

  function toggle(value: string) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange(Array.from(next));
  }

  return (
    <AdmissionsField
      id={id}
      label={label}
      help={help}
      error={error}
      className={className}
    >
      <div ref={rootRef} className="relative space-y-2">
        {selectedOptions.length ? (
          <div className="flex flex-wrap gap-1.5" aria-label={`Selected ${label}`}>
            {selectedOptions.map((option) => (
              <span
                key={option.value}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--issm-line)] bg-[var(--issm-surface-muted)] px-2.5 py-1 text-xs text-[var(--issm-ink)]"
              >
                <span className="break-words">{option.label}</span>
                <button
                  type="button"
                  aria-label={`Remove ${option.label}`}
                  className="issm-adm-focus-ring inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--issm-muted)] hover:bg-white hover:text-[var(--issm-ink)]"
                  onClick={() => toggle(option.value)}
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              </span>
            ))}
            <button
              type="button"
              className="px-1 text-xs font-semibold text-[var(--issm-navy)] underline"
              onClick={() => onChange([])}
            >
              Clear
            </button>
          </div>
        ) : null}

        <button
          type="button"
          id={id}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          onClick={() => setOpen((current) => !current)}
          className="issm-adm-focus-ring flex min-h-10 w-full items-center justify-between gap-3 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white px-3 py-2 text-left text-sm text-[var(--issm-ink)] hover:border-[var(--issm-navy)]"
        >
          <span className="min-w-0">{values.length ? `${values.length} selected` : `All ${label}`}</span>
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 text-[var(--issm-muted)] transition-transform", open && "rotate-180")}
            aria-hidden
          />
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
              <div className="mt-2 flex justify-between">
                <button type="button" className="text-xs font-semibold text-[var(--issm-navy)] hover:underline" onClick={() => onChange(options.filter((option) => !option.disabled).map((option) => option.value))}>
                  Select all
                </button>
                <button type="button" className="text-xs font-semibold text-[var(--issm-muted)] hover:text-[var(--issm-ink)]" onClick={() => onChange([])}>
                  Clear
                </button>
              </div>
            </div>
            <div role="group" aria-label={`${label} options`} className="max-h-56 overflow-y-auto p-1.5">
              {filtered.map((option) => {
                const checked = selected.has(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={checked}
                    disabled={option.disabled}
                    onClick={() => toggle(option.value)}
                    className="flex min-h-10 w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left text-sm text-[var(--issm-ink)] hover:bg-[var(--issm-surface-muted)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className={cn("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border", checked ? "border-[var(--issm-navy)] bg-[var(--issm-navy)] text-white" : "border-slate-400 bg-white")}>
                      {checked ? <Check className="h-3 w-3" aria-hidden /> : null}
                    </span>
                    <span className="min-w-0 whitespace-normal break-words leading-5">{option.label}</span>
                  </button>
                );
              })}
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
