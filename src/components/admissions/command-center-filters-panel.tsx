"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import { Button } from "@/components/ui/button";
import {
  ADMISSION_DATE_RANGE_PRESET_LABELS,
  ADMISSION_DATE_RANGE_PRESETS,
} from "@/lib/admissions/date-range-presets";
import {
  commandCenterFilterChips,
  commandCenterFilterCount,
  commandCenterFiltersHref,
  EMPTY_COMMAND_CENTER_FILTERS,
  isCommandCenterFilterEmpty,
  isLatestNavigation,
  withoutCommandCenterFilterValue,
  type CommandCenterFilterChip,
  type CommandCenterFilterOption,
  type CommandCenterFilterOptions,
  type CommandCenterFilters,
} from "@/lib/admissions/command-center-filters";

function toggleValue(current: string[], value: string, checked: boolean) {
  if (checked) return current.includes(value) ? current : [...current, value];
  return current.filter((entry) => entry !== value);
}

/** Fresh empty filter object so draft edits never mutate the shared constant. */
function emptyFilters(): CommandCenterFilters {
  return {
    ...EMPTY_COMMAND_CENTER_FILTERS,
    cycleIds: [],
    programmeIds: [],
    counsellorIds: [],
    sources: [],
    vendorIds: [],
    leadStatuses: [],
    stages: [],
    applicationStatuses: [],
    outcomes: [],
    from: null,
    to: null,
    unassigned: false,
    datePreset: EMPTY_COMMAND_CENTER_FILTERS.datePreset,
  };
}

function OptionGroup({
  title,
  hint,
  options,
  selected,
  onChange,
  searchable = false,
}: {
  title: string;
  hint?: string;
  options: CommandCenterFilterOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  searchable?: boolean;
}) {
  const [query, setQuery] = useState("");
  const visible = options.filter((option) =>
    option.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <fieldset className="m-0 min-w-0 rounded-lg border border-[var(--issm-line)] p-3">
      <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {title}
      </legend>
      {hint ? <p className="m-0 mb-2 text-[11px] text-[var(--issm-muted)]">{hint}</p> : null}
      {searchable ? (
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={`Search ${title.toLowerCase()}`}
          className="mb-2 h-9 w-full rounded-md border border-[var(--issm-line)] px-2 text-[13px]"
        />
      ) : null}
      <div className="max-h-36 space-y-1 overflow-auto pr-1">
        {visible.length === 0 ? (
          <p className="m-0 text-[12px] text-[var(--issm-muted)]">No options</p>
        ) : (
          visible.map((option) => (
            <label key={option.value} className="flex items-center gap-2 text-[13px] text-[var(--issm-ink)]">
              <input
                type="checkbox"
                checked={selected.includes(option.value)}
                onChange={(event) => onChange(toggleValue(selected, option.value, event.target.checked))}
              />
              <span className="min-w-0 truncate">{option.label}</span>
            </label>
          ))
        )}
      </div>
    </fieldset>
  );
}

export function CommandCenterFiltersPanel({
  filters,
  options,
  className,
  toolbar = false,
}: {
  filters: CommandCenterFilters;
  options: CommandCenterFilterOptions;
  className?: string;
  /** When true, render trigger/chips as flex siblings for a toolbar strip. */
  toolbar?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(filters);
  const [pending, startTransition] = useTransition();
  const requestId = useRef(0);
  const count = commandCenterFilterCount(filters);
  const chips = commandCenterFilterChips(filters, options);

  function openPanel() {
    setDraft(filters);
    setOpen(true);
  }

  function apply(next: CommandCenterFilters) {
    const token = ++requestId.current;
    const href = commandCenterFiltersHref("/admissions/dashboard", next);
    setOpen(false);
    setDraft(next);
    // Navigate outside startTransition so Suspense remount cannot cancel the URL update.
    if (!isLatestNavigation(token, requestId.current)) return;
    // Clearing to the bare dashboard must hard-navigate: App Router soft replace to the
    // same pathname often stalls behind Command Center streaming and leaves filters stuck.
    if (isCommandCenterFilterEmpty(next) && typeof window !== "undefined") {
      window.location.assign(href);
      return;
    }
    router.replace(href);
    router.refresh();
    startTransition(() => {
      setDraft(next);
    });
  }

  function removeChip(chip: CommandCenterFilterChip) {
    apply(withoutCommandCenterFilterValue(filters, chip.param, chip.value));
  }

  const trigger = (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={toolbar ? "order-2 min-h-10 rounded-[2px]" : "min-h-10 rounded-[2px]"}
        onClick={openPanel}
      >
        <SlidersHorizontal className="mr-1.5 h-4 w-4" aria-hidden />
        Advanced Filters
        {count > 0 ? (
          <span className="ml-2 inline-flex min-w-5 items-center justify-center rounded-[2px] bg-[var(--issm-navy)] px-1.5 text-[11px] font-bold text-white">
            {count}
          </span>
        ) : null}
      </Button>
      {count > 0 ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={toolbar ? "order-2 min-h-10 rounded-[2px]" : "min-h-10 rounded-[2px]"}
          onClick={() => apply(emptyFilters())}
        >
          Clear all
        </Button>
      ) : null}
    </>
  );

  const chipList =
    chips.length > 0 ? (
      <ul
        className={
          toolbar
            ? "order-5 m-0 flex w-full basis-full list-none flex-wrap gap-1.5 p-0"
            : "m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0"
        }
      >
        {chips.map((chip) => (
          <li key={`${chip.param}-${chip.value}`}>
            <button
              type="button"
              className="inline-flex min-h-8 items-center gap-1 rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-bg)] px-2 text-[12px] font-semibold text-[var(--issm-ink)]"
              onClick={() => removeChip(chip)}
            >
              {chip.label}
              <X className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">Remove {chip.label}</span>
            </button>
          </li>
        ))}
      </ul>
    ) : null;

  return (
    <div className={toolbar ? (className ?? "contents") : (className || undefined)}>
      {toolbar ? trigger : <div className="flex flex-wrap items-center gap-2">{trigger}</div>}
      {chipList}

      <AdmissionsModal
        open={open}
        onClose={() => setOpen(false)}
        title="Advanced Filters"
        description="Values inside one field match any selection. Different fields narrow the result together."
        className="sm:max-w-4xl"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => apply(emptyFilters())}
            >
              Clear All
            </Button>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={pending} onClick={() => apply(draft)}>
              Apply
            </Button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <OptionGroup
            title="Admission cycle"
            options={options.cycles}
            selected={draft.cycleIds}
            onChange={(cycleIds) => setDraft((current) => ({ ...current, cycleIds }))}
          />
          <OptionGroup
            title="Programme / Course"
            options={options.programmes}
            selected={draft.programmeIds}
            searchable
            onChange={(programmeIds) => setDraft((current) => ({ ...current, programmeIds }))}
          />
          <OptionGroup
            title="Employee / Counsellor"
            hint="Match any selected counsellor, or include unassigned prospects."
            options={options.counsellors}
            selected={draft.counsellorIds}
            searchable
            onChange={(counsellorIds) => setDraft((current) => ({ ...current, counsellorIds }))}
          />
          <OptionGroup
            title="Lead source"
            options={options.sources}
            selected={draft.sources}
            searchable
            onChange={(sources) => setDraft((current) => ({ ...current, sources }))}
          />
          <OptionGroup
            title="Lead vendor"
            options={options.vendors}
            selected={draft.vendorIds}
            searchable
            onChange={(vendorIds) => setDraft((current) => ({ ...current, vendorIds }))}
          />
          <OptionGroup
            title="Lead / Prospect status"
            options={options.leadStatuses}
            selected={draft.leadStatuses}
            onChange={(leadStatuses) =>
              setDraft((current) => ({
                ...current,
                leadStatuses: leadStatuses as CommandCenterFilters["leadStatuses"],
              }))
            }
          />
          <OptionGroup
            title="Admission stage"
            options={options.stages}
            selected={draft.stages}
            onChange={(stages) =>
              setDraft((current) => ({ ...current, stages: stages as CommandCenterFilters["stages"] }))
            }
          />
          <OptionGroup
            title="Application status"
            options={options.applicationStatuses}
            selected={draft.applicationStatuses}
            onChange={(applicationStatuses) =>
              setDraft((current) => ({
                ...current,
                applicationStatuses: applicationStatuses as CommandCenterFilters["applicationStatuses"],
              }))
            }
          />
          <OptionGroup
            title="Admission outcome"
            hint="Confirmation statuses already stored on the admission."
            options={options.outcomes}
            selected={draft.outcomes}
            onChange={(outcomes) =>
              setDraft((current) => ({ ...current, outcomes: outcomes as CommandCenterFilters["outcomes"] }))
            }
          />
          <fieldset className="m-0 rounded-lg border border-[var(--issm-line)] p-3 sm:col-span-2">
            <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Date range
            </legend>
            <div className="flex flex-wrap gap-2">
              {ADMISSION_DATE_RANGE_PRESETS.map((preset) => (
                <label key={preset} className="inline-flex items-center gap-1.5 text-[13px]">
                  <input
                    type="radio"
                    name="command-center-date-preset"
                    checked={draft.datePreset === preset}
                    onChange={() => setDraft((current) => ({ ...current, datePreset: preset }))}
                  />
                  {ADMISSION_DATE_RANGE_PRESET_LABELS[preset]}
                </label>
              ))}
            </div>
            {draft.datePreset === "CUSTOM" ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <label className="text-[12px] font-semibold text-[var(--issm-muted)]">
                  From
                  <input
                    type="date"
                    value={draft.from ?? ""}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, from: event.target.value || null }))
                    }
                    className="mt-1 block h-9 rounded-md border border-[var(--issm-line)] px-2 text-[13px] text-[var(--issm-ink)]"
                  />
                </label>
                <label className="text-[12px] font-semibold text-[var(--issm-muted)]">
                  To
                  <input
                    type="date"
                    value={draft.to ?? ""}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, to: event.target.value || null }))
                    }
                    className="mt-1 block h-9 rounded-md border border-[var(--issm-line)] px-2 text-[13px] text-[var(--issm-ink)]"
                  />
                </label>
              </div>
            ) : null}
            <label className="mt-3 flex items-center gap-2 text-[13px] font-semibold text-[var(--issm-ink)]">
              <input
                type="checkbox"
                checked={draft.unassigned}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, unassigned: event.target.checked }))
                }
              />
              Unassigned prospects
            </label>
          </fieldset>
        </div>
      </AdmissionsModal>
    </div>
  );
}
