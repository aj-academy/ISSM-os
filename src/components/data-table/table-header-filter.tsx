"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type HeaderFilterOption = {
  value: string;
  label: string;
};

type TableHeaderFilterProps = {
  label: string;
  value: string;
  options: HeaderFilterOption[];
  onChange: (value: string) => void;
  allValue?: string;
  className?: string;
};

/**
 * Compact table-header filter. Single-select with clear.
 * Shared across Super Admin, Admissions, Academics, and Placement.
 */
export function TableHeaderFilter({
  label,
  value,
  options,
  onChange,
  allValue = "ALL",
  className,
}: TableHeaderFilterProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const active = value && value !== allValue;
  const activeLabel = options.find((option) => option.value === value)?.label;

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

  return (
    <div ref={rootRef} className={cn("relative inline-flex max-w-full", className)}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          "inline-flex max-w-full items-center gap-1 rounded px-1 py-0.5 text-left text-xs font-semibold uppercase tracking-wide",
          active
            ? "text-[var(--issm-brand-dark)]"
            : "text-muted-foreground hover:text-[var(--issm-ink)]",
        )}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="truncate">{label}</span>
        <span aria-hidden>▾</span>
        {active && activeLabel ? (
          <span className="ml-1 truncate rounded bg-[var(--issm-brand-soft)] px-1.5 py-0.5 text-[10px] font-medium normal-case tracking-normal text-[var(--issm-brand-dark)]">
            {activeLabel}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label={`${label} filter`}
          className="absolute right-0 z-40 mt-1 max-h-72 min-w-[16rem] w-max max-w-[min(22rem,calc(100vw-2rem))] overflow-auto rounded-md border border-[var(--issm-line)] bg-white py-1 shadow-lg"
        >
          <button
            type="button"
            role="option"
            aria-selected={!active}
            className={cn(
              "block w-full px-3 py-1.5 text-left text-sm hover:bg-secondary/60",
              !active ? "font-semibold text-[var(--issm-brand-dark)]" : "text-[var(--issm-ink)]",
            )}
            onClick={() => {
              onChange(allValue);
              setOpen(false);
            }}
          >
            All
          </button>
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={selected}
                className={cn(
                  "block w-full whitespace-nowrap px-3 py-1.5 text-left text-sm hover:bg-secondary/60",
                  selected ? "font-semibold text-[var(--issm-brand-dark)]" : "text-[var(--issm-ink)]",
                )}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                {option.label}
              </button>
            );
          })}
          {active ? (
            <button
              type="button"
              className="mt-1 block w-full border-t border-[var(--issm-line)] px-3 py-1.5 text-left text-sm text-muted-foreground hover:bg-secondary/60"
              onClick={() => {
                onChange(allValue);
                setOpen(false);
              }}
            >
              Clear filter
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
