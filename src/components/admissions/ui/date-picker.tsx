"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import "react-day-picker/style.css";

function civilToDate(civil: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(civil)) return undefined;
  const [y, m, d] = civil.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function dateToCivil(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatCivilDisplay(civil: string): string {
  const date = civilToDate(civil);
  if (!date) return "Select date";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${date.getFullYear()}`;
}

/** Professional calendar date picker — civil YYYY-MM-DD value. */
export function AdmissionsDatePicker({
  value,
  onChange,
  placeholder = "Select date",
  disabled = false,
  "aria-label": ariaLabel = "Date",
  className,
  /** Inclusive calendar year floor (default: current − 40). Use ~90 for date of birth. */
  minYear,
  /** Inclusive calendar year ceiling (default: current + 5). */
  maxYear,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
  className?: string;
  minYear?: number;
  maxYear?: number;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const selected = useMemo(() => civilToDate(value), [value]);
  const [month, setMonth] = useState<Date>(() => selected ?? new Date());
  const [monthValue, setMonthValue] = useState(value);
  // Sync calendar month when the civil value prop changes (render-time adjust).
  if (value !== monthValue) {
    setMonthValue(value);
    if (selected) setMonth(selected);
  }

  const yearBounds = useMemo(() => {
    const nowYear = new Date().getFullYear();
    const startYear = minYear ?? nowYear - 40;
    const endYear = maxYear ?? nowYear + 5;
    return {
      startMonth: new Date(Math.min(startYear, endYear), 0, 1),
      endMonth: new Date(Math.max(startYear, endYear), 11, 31),
    };
  }, [maxYear, minYear]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative h-full w-full", className)}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        className={cn(
          "flex h-10 w-full items-center gap-2 bg-transparent px-2.5 text-left text-sm font-normal text-[var(--issm-ink)] outline-none",
          "disabled:cursor-not-allowed disabled:opacity-60",
        )}
        onClick={() => setOpen((prev) => !prev)}
      >
        <CalendarDays className="h-4 w-4 shrink-0 text-[var(--issm-muted)]" aria-hidden />
        <span
          className={cn(
            "min-w-0 flex-1 truncate font-normal",
            !value && "text-[var(--issm-muted)]",
          )}
        >
          {value ? formatCivilDisplay(value) : placeholder}
        </span>
      </button>

      {open ? (
        <div
          id={listboxId}
          role="dialog"
          aria-label={ariaLabel}
          className="absolute left-0 top-[calc(100%+4px)] z-[95] min-w-[19rem] rounded-[2px] border border-[var(--issm-line)] bg-white p-3 shadow-lg"
        >
          <DayPicker
            mode="single"
            selected={selected}
            month={month}
            onMonthChange={setMonth}
            captionLayout="dropdown"
            startMonth={yearBounds.startMonth}
            endMonth={yearBounds.endMonth}
            onSelect={(date) => {
              if (!date) return;
              onChange(dateToCivil(date));
              setOpen(false);
            }}
            className="issm-day-picker font-sans text-[0.875rem] [&_select]:h-10 [&_select]:max-h-10 [&_select]:min-h-10 [&_select]:cursor-pointer [&_select]:rounded-[2px] [&_select]:border [&_select]:border-[var(--issm-line)] [&_select]:bg-white [&_select]:px-2 [&_select]:font-sans [&_select]:text-[0.875rem] [&_select]:font-medium [&_select]:leading-normal [&_select]:text-[var(--issm-ink)] [&_select]:outline-none"
            classNames={{
              root: "rdp-root",
              months: "flex flex-col gap-2",
              month_caption: "relative flex items-center justify-center gap-2 px-8 pb-3 pt-1",
              caption_label: "sr-only",
              dropdowns: "flex items-center justify-center gap-2",
              dropdown_root:
                "relative inline-flex h-10 min-w-[5.75rem] items-center overflow-hidden rounded-[2px]",
              dropdown:
                "h-10 max-h-10 min-h-10 w-full cursor-pointer rounded-[2px] border border-[var(--issm-line)] bg-white px-2 font-sans text-[0.875rem] font-medium leading-normal text-[var(--issm-ink)] outline-none",
              months_dropdown: "min-w-[7rem]",
              years_dropdown: "min-w-[5.25rem]",
              nav: "absolute inset-x-0 top-1.5 flex items-center justify-between px-0.5",
              button_previous:
                "inline-flex h-8 w-8 items-center justify-center rounded-[2px] text-[var(--issm-muted)] hover:bg-[var(--issm-surface-muted)]",
              button_next:
                "inline-flex h-8 w-8 items-center justify-center rounded-[2px] text-[var(--issm-muted)] hover:bg-[var(--issm-surface-muted)]",
              weekdays: "mt-1 flex",
              weekday: "w-9 text-center text-[10px] font-medium uppercase text-[var(--issm-muted)]",
              week: "mt-1 flex",
              day: "p-0",
              day_button:
                "inline-flex h-9 w-9 items-center justify-center rounded-[2px] text-[13px] font-normal text-[var(--issm-ink)] hover:bg-[var(--issm-surface-muted)]",
              selected: "[&>button]:bg-[#c93656] [&>button]:text-white [&>button]:hover:bg-[#b02f4b]",
              today: "[&>button]:font-medium [&>button]:text-[#c93656]",
              outside: "[&>button]:text-[var(--issm-muted)]/50",
              disabled: "[&>button]:opacity-40",
              chevron: "fill-[var(--issm-muted)]",
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
