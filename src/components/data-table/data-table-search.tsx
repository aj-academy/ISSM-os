"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/utils";

type DataTableSearchProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  debounceMs?: number;
  className?: string;
  /** When true, shows a subtle updating hint (e.g. navigation pending). */
  loading?: boolean;
};

/**
 * Debounced search field with clear control and URL-friendly callbacks.
 * Safe for server-side search when paired with postgrestIlikeOr.
 *
 * Remount with a key when the URL `q` / dataset changes so draft state resets
 * without syncing via an effect.
 */
export function DataTableSearch({
  value,
  onChange,
  placeholder = "Search…",
  label = "Search",
  debounceMs = 300,
  className,
  loading = false,
}: DataTableSearchProps) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [pending, startTransition] = useTransition();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const committedRef = useRef(value);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function commit(next: string) {
    const trimmed = next.trim();
    if (trimmed === (committedRef.current ?? "").trim()) return;
    committedRef.current = trimmed;
    startTransition(() => onChange(trimmed));
  }

  function schedule(next: string) {
    setDraft(next);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => commit(next), debounceMs);
  }

  const busy = loading || pending;

  return (
    <div className={cn("relative min-w-0", className)}>
      <label htmlFor={id} className="mb-1 block text-sm text-muted-foreground">
        {label}
        {busy ? <span className="ml-2 text-xs font-normal">Updating…</span> : null}
      </label>
      <div className="relative">
        <input
          id={id}
          type="search"
          value={draft}
          placeholder={placeholder}
          autoComplete="off"
          aria-busy={busy}
          className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white py-1.5 pl-3 pr-9 text-sm outline-none focus-visible:border-[var(--issm-brand)] focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]/20"
          onChange={(event) => schedule(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              if (timerRef.current) clearTimeout(timerRef.current);
              commit((event.target as HTMLInputElement).value);
            }
            if (event.key === "Escape" && draft) {
              if (timerRef.current) clearTimeout(timerRef.current);
              setDraft("");
              commit("");
            }
          }}
        />
        {draft ? (
          <button
            type="button"
            aria-label="Clear search"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-secondary/60 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--issm-brand)]"
            onClick={() => {
              if (timerRef.current) clearTimeout(timerRef.current);
              setDraft("");
              commit("");
            }}
          >
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}
