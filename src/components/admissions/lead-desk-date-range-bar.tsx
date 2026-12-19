"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { AdmissionsDatePicker } from "@/components/admissions/ui/date-picker";
import {
  ADMISSION_DATE_RANGE_PRESET_LABELS,
  LEAD_DESK_QUICK_DATE_PRESETS,
  type AdmissionDateRangePreset,
} from "@/lib/admissions/date-range-presets";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import { cn } from "@/lib/utils";

function isoToCivil(iso: string | null, timeZone: string | null): string {
  if (!iso) return "";
  try {
    const zone = timeZone?.trim() || "UTC";
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function civilBoundsForPreset(
  preset: AdmissionDateRangePreset,
  from: string,
  to: string,
  timeZone: string | null,
): { from: string; to: string } {
  if (preset === "CUSTOM") {
    return { from, to };
  }
  if (preset === "ALL") {
    return { from: "", to: "" };
  }
  const range = resolveInstitutionDateRange({
    preset,
    customFrom: from || null,
    customTo: to || null,
    timeZone,
  });
  return {
    from: isoToCivil(range.fromIso, timeZone),
    to: isoToCivil(range.toIso, timeZone),
  };
}

export type LeadDeskDateRangeValue = {
  preset: AdmissionDateRangePreset;
  from: string;
  to: string;
  queue: string;
  /** Primary acquisition source code, or ALL / NONE. */
  source?: string;
};

export type LeadDeskSourceOption = {
  value: string;
  label: string;
};

export type LeadDeskQueueOption = {
  key: string;
  label: string;
  /** Optional live queue total shown in the dropdown (e.g. Overdue · 4). */
  count?: number | null;
};

const FIELD_LABEL_GREY = "#f3f4f6";

function InlineField({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex min-h-10 min-w-0 w-full items-stretch overflow-visible rounded-[2px] border border-[var(--issm-line)] bg-white sm:flex-1",
        className,
      )}
    >
      <span
        className="inline-flex shrink-0 items-center gap-1.5 rounded-l-[2px] border-r border-[var(--issm-line)] px-2.5 text-[11px] font-semibold text-[var(--issm-muted)]"
        style={{ backgroundColor: FIELD_LABEL_GREY }}
      >
        {label}
        <span aria-hidden className="font-normal text-[var(--issm-line)]">
          |
        </span>
      </span>
      <div className="min-w-0 flex-1 overflow-visible bg-white">{children}</div>
    </div>
  );
}

/** Match DataTable / Admissions control font (common Lead Desk dropdown style). */
const selectClass =
  "lead-desk-select h-10 w-full cursor-pointer appearance-none rounded-[2px] border-0 bg-transparent bg-[length:12px] bg-[right_0.55rem_center] bg-no-repeat px-2.5 pr-7 font-sans text-[0.875rem] font-medium leading-normal text-[var(--issm-ink)] outline-none [background-image:url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%236b7280%22 stroke-width=%222.5%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E')]";

export function LeadDeskDateRangeBar({
  value,
  queueOptions,
  sourceOptions = [],
  timeZone = null,
  busy = false,
  onGo,
  filtersSlot = null,
  className,
  showQueue = true,
  showSource = false,
  testId = "lead-desk-date-range",
}: {
  value: LeadDeskDateRangeValue;
  queueOptions: LeadDeskQueueOption[];
  sourceOptions?: LeadDeskSourceOption[];
  timeZone?: string | null;
  busy?: boolean;
  onGo: (next: LeadDeskDateRangeValue) => void;
  /** Optional Filters trigger — full-width under fields on mobile, inline on desktop. */
  filtersSlot?: ReactNode;
  className?: string;
  /** When false, hide the Queue field (Applications desk date-only control). */
  showQueue?: boolean;
  /** Lead Desk primary acquisition source filter. */
  showSource?: boolean;
  testId?: string;
}) {
  const initialBounds = useMemo(
    () => civilBoundsForPreset(value.preset, value.from, value.to, timeZone),
    [value.preset, value.from, value.to, timeZone],
  );
  const [preset, setPreset] = useState<AdmissionDateRangePreset>(value.preset);
  const [from, setFrom] = useState(initialBounds.from);
  const [to, setTo] = useState(initialBounds.to);
  const [queue, setQueue] = useState(value.queue || "ALL");
  const [source, setSource] = useState(value.source || "ALL");
  const appliedRangeKey = `${value.preset}|${value.from}|${value.to}|${value.queue || "ALL"}|${value.source || "ALL"}|${timeZone ?? ""}`;
  const [syncedRangeKey, setSyncedRangeKey] = useState(appliedRangeKey);
  if (appliedRangeKey !== syncedRangeKey) {
    setSyncedRangeKey(appliedRangeKey);
    const bounds = civilBoundsForPreset(value.preset, value.from, value.to, timeZone);
    setPreset(value.preset);
    setFrom(bounds.from);
    setTo(bounds.to);
    setQueue(value.queue || "ALL");
    setSource(value.source || "ALL");
  }

  const rangeError =
    from && to && from > to ? "End date must be on or after the start date." : null;

  const quickOptions = useMemo(() => {
    const keys: AdmissionDateRangePreset[] = showQueue
      ? [...LEAD_DESK_QUICK_DATE_PRESETS]
      : ["LAST_30_DAYS", "LAST_7_DAYS", ...LEAD_DESK_QUICK_DATE_PRESETS, "ALL"];
    if (!keys.includes(preset)) {
      keys.push(preset === "ALL" && showQueue ? "CUSTOM" : preset);
    }
    return Array.from(new Set(keys));
  }, [preset, showQueue]);

  function onQuickChange(nextPreset: AdmissionDateRangePreset) {
    setPreset(nextPreset);
    if (nextPreset === "CUSTOM") return;
    if (nextPreset === "ALL") {
      setFrom("");
      setTo("");
      return;
    }
    const bounds = civilBoundsForPreset(nextPreset, "", "", timeZone);
    setFrom(bounds.from);
    setTo(bounds.to);
  }

  function onStartChange(nextFrom: string) {
    setFrom(nextFrom);
    setPreset("CUSTOM");
  }

  function onEndChange(nextTo: string) {
    setTo(nextTo);
    setPreset("CUSTOM");
  }

  function submit() {
    if (rangeError) return;
    if (preset !== "ALL" && (!from || !to)) return;
    onGo({
      preset,
      from: preset === "CUSTOM" ? from : "",
      to: preset === "CUSTOM" ? to : "",
      queue,
      source: showSource ? source : value.source || "ALL",
    });
  }

  return (
    <div
      className={cn(
        "lead-desk-date-range flex flex-col gap-2 rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5 sm:flex-row sm:flex-wrap sm:items-center",
        className,
      )}
      data-testid={testId}
    >
      <div className="grid w-full grid-cols-1 gap-2 min-[480px]:grid-cols-2 sm:contents">
        {showQueue ? (
          <InlineField label="Queue" className="sm:min-w-[11rem] sm:flex-[1.15]">
            <select
              value={queue}
              onChange={(event) => setQueue(event.target.value)}
              className={selectClass}
              aria-label="Queue"
            >
              {queueOptions.map((option) => (
                <option key={option.key} value={option.key}>
                  {typeof option.count === "number"
                    ? `${option.label} · ${option.count}`
                    : option.label}
                </option>
              ))}
            </select>
          </InlineField>
        ) : null}

        {showSource ? (
          <InlineField label="Source" className="sm:min-w-[11rem] sm:flex-[1.15]">
            <select
              value={source}
              onChange={(event) => setSource(event.target.value)}
              className={selectClass}
              aria-label="Source"
            >
              <option value="ALL">All Sources</option>
              {sourceOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </InlineField>
        ) : null}

        <InlineField label="Quick" className="sm:min-w-[10rem] sm:flex-[1.1]">
          <select
            value={showQueue && preset === "ALL" ? "CUSTOM" : preset}
            onChange={(event) => onQuickChange(event.target.value as AdmissionDateRangePreset)}
            className={selectClass}
            aria-label="Quick"
          >
            {quickOptions.map((key) => (
              <option key={key} value={key}>
                {ADMISSION_DATE_RANGE_PRESET_LABELS[key]}
              </option>
            ))}
          </select>
        </InlineField>

        <InlineField label="Start date" className="relative z-20 sm:min-w-[10.5rem] sm:flex-1">
          <AdmissionsDatePicker
            value={from}
            onChange={onStartChange}
            aria-label="Start date"
            disabled={busy}
          />
        </InlineField>

        <InlineField label="End date" className="relative z-20 sm:min-w-[10.5rem] sm:flex-1">
          <AdmissionsDatePicker
            value={to}
            onChange={onEndChange}
            aria-label="End date"
            disabled={busy}
          />
        </InlineField>
      </div>

      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
        <Button
          type="button"
          size="sm"
          className="h-10 min-w-[4.5rem] flex-1 rounded-[2px] px-4 sm:flex-none"
          disabled={
            busy || Boolean(rangeError) || (preset !== "ALL" && (!from || !to))
          }
          onClick={submit}
        >
          Go
        </Button>
        {filtersSlot ? (
          <div className="flex min-w-0 flex-1 sm:flex-none [&_button]:h-10 [&_button]:w-full sm:[&_button]:w-auto">
            {filtersSlot}
          </div>
        ) : null}
      </div>

      {rangeError ? (
        <p className="m-0 w-full text-[11px] text-[var(--issm-danger)]" role="alert">
          {rangeError}
        </p>
      ) : null}
    </div>
  );
}
