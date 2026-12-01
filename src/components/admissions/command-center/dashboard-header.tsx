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
import { resolveDateRangePreset } from "@/lib/admissions/date-range-presets";
import { cn } from "@/lib/utils";

function isoDateDaysAgo(days: number, end = new Date()) {
  const endCivil = end.toISOString().slice(0, 10);
  const start = new Date(`${endCivil}T12:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return { from: start.toISOString().slice(0, 10), to: endCivil };
}

function civilBounds(filters: CommandCenterFilters): { from: string; to: string } {
  if (filters.datePreset === "CUSTOM" && filters.from && filters.to) {
    return { from: filters.from, to: filters.to };
  }
  if (filters.datePreset === "CUSTOM" && filters.from) {
    return { from: filters.from, to: filters.to ?? filters.from };
  }
  const resolved = resolveDateRangePreset(filters.datePreset, filters.from, filters.to);
  const fallback = isoDateDaysAgo(7);
  return {
    from: resolved.from?.slice(0, 10) ?? fallback.from,
    to: resolved.to?.slice(0, 10) ?? fallback.to,
  };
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
  const [from, setFrom] = useState(bounds.from);
  const [to, setTo] = useState(bounds.to);
  const [dateOpen, setDateOpen] = useState(false);

  const boundsKey = `${bounds.from}|${bounds.to}`;
  const [syncedBoundsKey, setSyncedBoundsKey] = useState(boundsKey);
  if (boundsKey !== syncedBoundsKey) {
    setSyncedBoundsKey(boundsKey);
    setFrom(bounds.from);
    setTo(bounds.to);
  }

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
    setFrom(nextFrom);
    setTo(nextTo);
    navigate({ ...filters, datePreset: "CUSTOM", from: nextFrom, to: nextTo });
  }

  return (
    <header
      className={cn(
        "rounded-2xl border border-[var(--issm-line)] bg-[linear-gradient(180deg,#ffffff_0%,#f7f9fc_100%)] px-4 py-3.5 shadow-[0_10px_28px_rgba(24,38,91,0.06)] sm:px-5",
        className,
      )}
      data-testid="command-center-header"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="m-0 text-[18px] font-bold tracking-tight text-[var(--issm-navy)] sm:text-[22px]">
            Admissions Command Center
          </h1>
          <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">
            Track leads, applications and admissions in real time.
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <DateRangeTrigger
            from={from}
            to={to}
            disabled={pending}
            onClick={() => setDateOpen(true)}
            className="w-full sm:w-auto"
          />

          {filterOptions ? (
            <div className="min-w-0 grow sm:grow-0">
              <CommandCenterFiltersPanel filters={filters} options={filterOptions} />
            </div>
          ) : (
            <Button type="button" size="sm" variant="outline" className="min-h-10 rounded-xl" disabled>
              <SlidersHorizontal className="mr-1.5 h-4 w-4" aria-hidden />
              Advanced Filters
            </Button>
          )}
          <Button asChild size="sm" variant="outline" className="min-h-10 rounded-xl">
            <Link href={commandCenterFiltersHref("/admissions/dashboard", filters)}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Refresh
            </Link>
          </Button>
          <Button
            asChild
            size="sm"
            className="min-h-10 rounded-xl bg-[var(--issm-navy)] hover:bg-[var(--issm-navy)]/90"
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
