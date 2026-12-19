"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, RefreshCw, SlidersHorizontal } from "lucide-react";
import { CommandCenterFiltersPanel } from "@/components/admissions/command-center-filters-panel";
import {
  DateRangeDialog,
  DateRangeTrigger,
} from "@/components/admissions/command-center/date-range-dialog";
import { Button } from "@/components/ui/button";
import {
  commandCenterFiltersHref,
  type CommandCenterFilterOptions,
  type CommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import { ISSM_DISPLAY_TIME_ZONE } from "@/lib/datetime/display-format";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import { utcIsoToCivilDateTime } from "@/lib/placement/institution-datetime";
import { cn } from "@/lib/utils";

function civilBounds(filters: CommandCenterFilters): { from: string; to: string } {
  if (filters.datePreset === "CUSTOM" && filters.from && filters.to) {
    return { from: filters.from, to: filters.to };
  }
  if (filters.datePreset === "CUSTOM" && filters.from) {
    return { from: filters.from, to: filters.to ?? filters.from };
  }
  const range = resolveInstitutionDateRange({
    preset: filters.datePreset,
    customFrom: filters.from,
    customTo: filters.to,
    timeZone: ISSM_DISPLAY_TIME_ZONE,
  });
  const from = range.fromIso
    ? utcIsoToCivilDateTime(range.fromIso, range.timeZone).slice(0, 10)
    : "";
  const to = range.toIso
    ? utcIsoToCivilDateTime(range.toIso, range.timeZone).slice(0, 10)
    : from;
  return { from, to };
}

export function DashboardHeader({
  filters,
  filterOptions,
  primaryCta,
  className,
}: {
  filters: CommandCenterFilters;
  filterOptions?: CommandCenterFilterOptions;
  primaryCta: { href: string; label: string };
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const requestId = useRef(0);
  const bounds = useMemo(() => civilBounds(filters), [filters]);
  const from = bounds.from;
  const to = bounds.to;
  const [dateOpen, setDateOpen] = useState(false);

  function navigate(next: CommandCenterFilters) {
    const token = ++requestId.current;
    const href = commandCenterFiltersHref("/admissions/dashboard", next);
    startTransition(() => {
      if (token !== requestId.current) return;
      router.replace(href);
      router.refresh();
    });
  }

  function applyCustomRange(nextFrom: string, nextTo: string) {
    navigate({ ...filters, datePreset: "CUSTOM", from: nextFrom, to: nextTo });
  }

  return (
    <header
      className={cn(
        "rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5 shadow-[var(--issm-shadow-soft)] sm:px-4",
        className,
      )}
      data-testid="command-center-header"
    >
      <h1 className="sr-only">Admissions Command Center</h1>

      <div className="flex flex-wrap items-center gap-2">
        <DateRangeTrigger
          from={from}
          to={to}
          disabled={pending}
          onClick={() => setDateOpen(true)}
          className="order-1 mr-auto w-full sm:w-auto"
        />

        {filterOptions ? (
          <CommandCenterFiltersPanel
            filters={filters}
            options={filterOptions}
            toolbar
          />
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="order-2 min-h-10 rounded-[2px]"
            disabled
          >
            <SlidersHorizontal className="mr-1.5 h-4 w-4" aria-hidden />
            Advanced Filters
          </Button>
        )}

        <Button
          asChild
          size="sm"
          variant="outline"
          className="order-3 min-h-10 rounded-[2px]"
        >
          <Link href={commandCenterFiltersHref("/admissions/dashboard", filters)}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Refresh
          </Link>
        </Button>

        <Button
          asChild
          size="sm"
          className="order-4 min-h-10 rounded-[2px] bg-[var(--issm-navy)] hover:bg-[var(--issm-navy)]/90"
        >
          <Link href={primaryCta.href}>
            {primaryCta.label.startsWith("+") ? (
              primaryCta.label
            ) : (
              <>
                <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                {primaryCta.label}
              </>
            )}
          </Link>
        </Button>
      </div>

      <DateRangeDialog
        open={dateOpen}
        onClose={() => setDateOpen(false)}
        from={from}
        to={to}
        onApply={applyCustomRange}
      />
    </header>
  );
}
