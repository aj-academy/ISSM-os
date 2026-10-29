"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

export type CallsMultiSelectOption = {
  value: string;
  label: string;
};

/**
 * Multi-select dropdown that stays open while toggling options.
 * Designed for Counsellor / Outcome filters on Calls / Activities.
 */
export function CallsMultiSelect({
  id,
  label,
  options,
  values,
  onChange,
  placeholder = "All",
  disabled = false,
}: {
  id: string;
  label: string;
  options: CallsMultiSelectOption[];
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = useMemo(() => new Set(values), [values]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((option) => option.label.toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const summary = (() => {
    if (values.length === 0) return placeholder;
    const labels = values
      .map((value) => options.find((option) => option.value === value)?.label ?? value)
      .filter(Boolean);
    if (labels.length === 1) return labels[0];
    return `${labels[0]} +${labels.length - 1}`;
  })();

  function toggle(value: string) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange([...next]);
  }

  function selectAllVisible() {
    const next = new Set(selected);
    for (const option of filtered) next.add(option.value);
    onChange([...next]);
  }

  return (
    <div ref={rootRef} className="relative w-full min-w-0 space-y-1 sm:w-auto sm:min-w-[11rem]">
      <label htmlFor={id} className="block text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
        {label}
      </label>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className="flex h-11 w-full items-center justify-between gap-2 rounded-md border border-[var(--issm-line)] bg-white px-2.5 text-left text-xs font-medium text-[var(--issm-ink)] disabled:opacity-60 sm:h-9"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="truncate">{summary}</span>
        <span aria-hidden className="text-[10px] text-[var(--issm-muted)]">
          ▼
        </span>
      </button>
      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          aria-label={label}
          className="absolute left-0 z-40 mt-1 w-full max-w-[calc(100vw-1.5rem)] rounded-md border border-[var(--issm-line)] bg-white p-2 shadow-lg sm:min-w-[14rem]"
        >
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${label.toLowerCase()}...`}
            className="mb-2 h-8 w-full rounded border border-[var(--issm-line)] px-2 text-xs"
            aria-label={`Search ${label}`}
          />
          <div className="mb-1 flex gap-2">
            <button
              type="button"
              className="text-[11px] font-semibold text-[var(--issm-brand-dark)]"
              onClick={selectAllVisible}
            >
              Select All
            </button>
            <button
              type="button"
              className="text-[11px] font-semibold text-[var(--issm-muted)]"
              onClick={() => onChange([])}
            >
              Clear All
            </button>
          </div>
          <ul className="m-0 max-h-48 list-none space-y-0.5 overflow-y-auto p-0">
            {filtered.map((option) => {
              const checked = selected.has(option.value);
              return (
                <li key={option.value}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-1.5 py-1.5 text-xs hover:bg-[var(--issm-bg)] sm:min-h-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(option.value)}
                      className="h-4 w-4"
                    />
                    <span className="truncate">{option.label}</span>
                  </label>
                </li>
              );
            })}
            {filtered.length === 0 ? (
              <li className="px-1.5 py-2 text-[11px] text-[var(--issm-muted)]">No matches</li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
