"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Presentation shell for Admissions search.
 * Parents supply `onSubmit` wired to existing authorized search routing.
 * Does not invent a cross-institution search API.
 */
export function AdmissionsNavigationSearchTrigger({
  initialQuery = "",
  onSubmit,
  className,
}: {
  initialQuery?: string;
  onSubmit: (query: string) => void;
  className?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [open, setOpen] = useState(Boolean(initialQuery.trim()));
  const inputRef = useRef<HTMLInputElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  return (
    <div className={cn("flex min-w-0 items-center justify-end gap-1", className)}>
      {!open ? (
        <button
          type="button"
          className="issm-adm-focus-ring inline-flex h-11 w-11 items-center justify-center rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white text-[var(--issm-navy)] hover:border-[var(--issm-brand)] sm:hidden"
          aria-expanded={false}
          aria-controls={panelId}
          aria-label="Open search"
          onClick={() => setOpen(true)}
        >
          <Search className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
      <form
        id={panelId}
        className={cn(
          "min-w-0 items-center gap-1",
          open ? "flex w-full" : "hidden sm:flex",
        )}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(query);
        }}
      >
        <label htmlFor={`${panelId}-input`} className="sr-only">
          Search leads, applications, offers, admissions
        </label>
        <input
          ref={inputRef}
          id={`${panelId}-input`}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Lead / App / Name / Mobile"
          className="h-11 w-full min-w-0 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white px-3 text-[13px] text-[var(--issm-ink)] outline-none focus:border-[var(--issm-brand)] focus:ring-2 focus:ring-[var(--issm-focus-ring)] sm:h-9 sm:w-44 md:w-52"
        />
        <button
          type="submit"
          className="issm-adm-focus-ring h-11 shrink-0 rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white px-3 text-[12px] font-bold text-[var(--issm-navy)] hover:border-[var(--issm-brand)] sm:h-9"
        >
          Search
        </button>
        {open ? (
          <button
            type="button"
            className="issm-adm-focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white text-[var(--issm-navy)] sm:hidden"
            aria-label="Close search"
            onClick={() => setOpen(false)}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </form>
    </div>
  );
}
