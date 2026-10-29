import Link from "next/link";
import type { ReactNode } from "react";
import {
  AGING_BUCKET_ORDER,
  formatPeriodDelta,
  type GrowthTrendPoint,
  type LeadRiskItem,
  type PeriodDelta,
  type StageAgingRow,
} from "@/lib/admissions/dashboard-intelligence";
import { cn } from "@/lib/utils";
import { ClickableSurface, NavChevron, ProgressBar, sourceColorAt } from "./dashboard-primitives";

const SERIES = [
  { key: "newLeads" as const, label: "New leads", color: "var(--issm-navy)" },
  { key: "submittedApplications" as const, label: "Submitted applications", color: "var(--issm-brand)" },
  { key: "confirmedAdmissions" as const, label: "Confirmed admissions", color: "var(--issm-green)" },
];

export function MetricKindBadge({ kind }: { kind: "stock" | "period" | "cohort" }) {
  const label =
    kind === "stock" ? "Pipeline inventory" : kind === "period" ? "In date range" : "Cohort";
  return (
    <span className="inline-flex rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
      {label}
    </span>
  );
}

export function ExecutiveKpiCard({
  label,
  value,
  hint,
  href,
  delta,
  kind,
  tone = "default",
  icon,
}: {
  label: string;
  value: number | string;
  hint: string;
  href: string;
  delta?: PeriodDelta | null;
  kind: "stock" | "period" | "cohort";
  tone?: "default" | "brand" | "success" | "warning";
  icon: ReactNode;
}) {
  return (
    <ClickableSurface
      href={href}
      ariaLabel={`${label}: ${value}. ${hint}`}
      className="flex h-full flex-col p-4"
      data-testid="executive-kpi"
    >
      <div className="flex items-start justify-between gap-2">
        <span
          className={cn(
            "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]",
            tone === "success" && "text-[var(--issm-green)]",
            tone === "warning" && "text-[var(--issm-amber)]",
            tone === "brand" && "text-[var(--issm-brand)]",
            tone === "default" && "text-[var(--issm-navy)]",
          )}
          aria-hidden
        >
          {icon}
        </span>
        <div className="flex items-center gap-2">
          <MetricKindBadge kind={kind} />
          <NavChevron />
        </div>
      </div>
      <p className="m-0 mt-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-1 text-[28px] font-bold leading-none tabular-nums text-[var(--issm-ink)] sm:text-[30px]">
        {value}
      </p>
      <p className="m-0 mt-2 text-[12px] text-[var(--issm-muted)]">{hint}</p>
      {delta ? (
        <p
          className={cn(
            "m-0 mt-2 text-[12px] font-medium",
            delta.available && (delta.absoluteChange ?? 0) > 0
              ? "text-[var(--issm-green)]"
              : delta.available && (delta.absoluteChange ?? 0) < 0
                ? "text-[var(--issm-amber)]"
                : "text-[var(--issm-muted)]",
          )}
        >
          {formatPeriodDelta(delta)}
        </p>
      ) : null}
    </ClickableSurface>
  );
}

export function GrowthTrendChart({
  points,
  granularity,
  dateRangeLabel,
  complete = true,
}: {
  points: GrowthTrendPoint[];
  granularity: string;
  dateRangeLabel: string;
  complete?: boolean;
}) {
  if (points.length === 0 || points.every((p) => p.newLeads + p.submittedApplications + p.confirmedAdmissions === 0)) {
    return (
      <div className="rounded-[10px] border border-dashed border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-10 text-center text-[13px] text-[var(--issm-muted)]">
        No growth activity in {dateRangeLabel}.
      </div>
    );
  }

  const max = Math.max(
    ...points.flatMap((p) => [p.newLeads, p.submittedApplications, p.confirmedAdmissions]),
    1,
  );
  const visible = points.length > 24 ? points.filter((_, i) => i % Math.ceil(points.length / 24) === 0 || i === points.length - 1) : points;

  return (
    <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
      {!complete ? (
        <p className="m-0 mb-3 rounded-md border border-[var(--issm-amber)]/40 bg-[var(--issm-amber)]/10 px-3 py-2 text-[12px] text-[var(--issm-ink)]">
          Growth trend totals may be incomplete for this range — underlying series failed a completeness check.
        </p>
      ) : null}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[12px] text-[var(--issm-muted)]">
          Grouped by {granularity} · event dates (leads created, apps submitted, confirmations confirmed)
        </p>
        <ul className="m-0 flex flex-wrap gap-3 p-0">
          {SERIES.map((series) => (
            <li key={series.key} className="list-none flex items-center gap-1.5 text-[12px] text-[var(--issm-ink)]">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: series.color }} aria-hidden />
              {series.label}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex h-48 items-end gap-1.5 overflow-x-auto pb-6" role="img" aria-label="Admissions growth trend">
        {visible.map((point) => (
          <div key={point.key} className="flex min-w-[2.25rem] flex-1 flex-col items-center gap-1">
            <div className="flex h-40 w-full items-end justify-center gap-0.5">
              {SERIES.map((series) => {
                const value = point[series.key];
                const height = Math.max(value > 0 ? 8 : 0, (value / max) * 100);
                return (
                  <div
                    key={series.key}
                    title={`${point.label}: ${series.label} ${value}`}
                    className="w-[30%] max-w-[10px] rounded-t-sm"
                    style={{ height: `${height}%`, background: series.color, opacity: value === 0 ? 0.15 : 1 }}
                  />
                );
              })}
            </div>
            <span className="max-w-full truncate text-[10px] text-[var(--issm-muted)]">{point.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function StageAgingChart({
  rows,
  note,
  truncated,
  sampledApplicationCount,
  eligibleApplicationCount,
}: {
  rows: StageAgingRow[];
  note: string;
  truncated: boolean;
  sampledApplicationCount: number;
  eligibleApplicationCount: number | null;
}) {
  const active = rows.filter((row) => row.pending > 0);
  if (active.length === 0) {
    return (
      <div className="space-y-3">
        {truncated ? (
          <p className="m-0 rounded-md border border-[var(--issm-amber)]/40 bg-[var(--issm-amber)]/10 px-3 py-2 text-[12px] text-[var(--issm-ink)]">
            Stage aging is based on a safety sample of {sampledApplicationCount} of{" "}
            {eligibleApplicationCount ?? "an unknown number of"} eligible applications; totals may be incomplete.
          </p>
        ) : null}
        <div className="rounded-[10px] border border-dashed border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]">
          No applicants currently waiting in process-queue stages.
        </div>
      </div>
    );
  }
  const max = Math.max(...active.map((row) => row.pending), 1);
  const colors = {
    "0_2": "var(--issm-green)",
    "3_7": "var(--issm-amber)",
    "8_plus": "#b45309",
  } as const;

  return (
    <div className="space-y-3">
      {truncated ? (
        <p className="m-0 rounded-md border border-[var(--issm-amber)]/40 bg-[var(--issm-amber)]/10 px-3 py-2 text-[12px] text-[var(--issm-ink)]">
          Stage aging is based on a safety sample of {sampledApplicationCount} of{" "}
          {eligibleApplicationCount ?? "an unknown number of"} eligible applications; totals may be incomplete.
        </p>
      ) : null}
      <p className="m-0 text-[12px] text-[var(--issm-muted)]">{note}</p>
      <ul className="m-0 flex flex-wrap gap-3 p-0">
        {AGING_BUCKET_ORDER.map((bucket) => (
          <li key={bucket.key} className="list-none flex items-center gap-1.5 text-[12px]">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colors[bucket.key] }} aria-hidden />
            {bucket.label}
          </li>
        ))}
      </ul>
      <ul className="m-0 grid gap-2 p-0">
        {active.map((row) => (
          <li key={row.stageKey} className="list-none">
            <ClickableSurface href={row.href} className="px-3 py-2.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[var(--issm-ink)]">{row.stageLabel}</span>
                <span className="text-[13px] font-bold tabular-nums">{row.pending}</span>
              </div>
              <div
                className="flex h-3 overflow-hidden rounded-full bg-[var(--issm-bg)]"
                style={{ width: `${Math.max(12, (row.pending / max) * 100)}%` }}
              >
                {AGING_BUCKET_ORDER.map((bucket) => {
                  const value = row.buckets[bucket.key];
                  if (value <= 0) return null;
                  return (
                    <div
                      key={bucket.key}
                      title={`${bucket.label}: ${value}`}
                      style={{
                        width: `${(value / row.pending) * 100}%`,
                        background: colors[bucket.key],
                      }}
                    />
                  );
                })}
              </div>
            </ClickableSurface>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LeadRiskMonitor({
  items,
  linkTo,
}: {
  items: LeadRiskItem[];
  linkTo: (href: string) => string;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-[10px] border border-dashed border-[var(--issm-line)] px-3 py-6 text-center text-[12px] text-[var(--issm-muted)]">
        No risk indicators available.
      </div>
    );
  }
  return (
    <ul className="m-0 grid gap-2 p-0 sm:grid-cols-2">
      {items.map((item) => (
        <li key={item.key} className="list-none">
          <ClickableSurface
            href={linkTo(item.href)}
            data-testid="operational-alert"
            className={cn(
              "px-3 py-3",
              item.severity === "urgent" && item.count > 0 && "border-[var(--issm-amber)]/35",
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="m-0 text-[12px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  {item.label}
                </p>
                <p className="m-0 mt-1 text-[22px] font-bold tabular-nums text-[var(--issm-ink)]">{item.count}</p>
                <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">{item.hint}</p>
              </div>
              <NavChevron />
            </div>
          </ClickableSurface>
        </li>
      ))}
    </ul>
  );
}

export function SourceConversionChart({
  rows,
  dateRangeLabel,
  hrefForSource,
}: {
  rows: Array<Record<string, unknown>>;
  dateRangeLabel: string;
  hrefForSource: (source: string) => string;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-[10px] border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]">
        No primary-source leads in {dateRangeLabel}.
      </div>
    );
  }

  const parsed = rows.map((row) => ({
    source: String(row.source ?? "OTHER"),
    leads: Number(row.leads ?? 0),
    applications: Number(row.applications ?? 0),
    confirmed: Number(row.confirmedAdmissions ?? row.confirmed ?? 0),
  }));
  const max = Math.max(...parsed.flatMap((row) => [row.leads, row.applications, row.confirmed]), 1);

  return (
    <div className="space-y-3">
      <p className="m-0 text-[12px] text-[var(--issm-muted)]">
        Primary source attribution · {dateRangeLabel} · one lead counted once
      </p>
      <ul className="m-0 flex flex-wrap gap-3 p-0 text-[12px]">
        <li className="list-none flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--issm-navy)]" /> Leads
        </li>
        <li className="list-none flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--issm-brand)]" /> Applications
        </li>
        <li className="list-none flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--issm-green)]" /> Confirmed
        </li>
      </ul>
      <ul className="m-0 grid gap-2 p-0">
        {parsed.map((row, index) => (
          <li key={row.source} className="list-none">
            <ClickableSurface href={hrefForSource(row.source)} className="p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: sourceColorAt(index) }}
                    aria-hidden
                  />
                  <span className="truncate text-[13px] font-semibold text-[var(--issm-ink)]">{row.source}</span>
                </span>
                <NavChevron />
              </div>
              <div className="grid gap-1.5">
                {(
                  [
                    ["Leads", row.leads, "var(--issm-navy)"],
                    ["Applications", row.applications, "var(--issm-brand)"],
                    ["Confirmed", row.confirmed, "var(--issm-green)"],
                  ] as const
                ).map(([label, value, color]) => (
                  <div key={label} className="flex items-center gap-2">
                    <span className="w-24 shrink-0 text-[11px] text-[var(--issm-muted)]">{label}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--issm-bg)]">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${(value / max) * 100}%`, background: color }}
                      />
                    </div>
                    <span className="w-8 text-right text-[12px] font-semibold tabular-nums">{value}</span>
                  </div>
                ))}
              </div>
            </ClickableSurface>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProgrammeComparisonChart({
  rows,
  dateRangeLabel,
  hrefForProgramme,
}: {
  rows: Array<Record<string, unknown>>;
  dateRangeLabel: string;
  hrefForProgramme: (programmeId: string, programme: string) => string;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-[10px] border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]">
        No programme-linked leads in {dateRangeLabel}.
      </div>
    );
  }
  const parsed = rows.map((row) => ({
    id: typeof row.programmeId === "string" ? row.programmeId : "",
    name: String(row.programme ?? "—"),
    leads: Number(row.leads ?? 0),
    applications: Number(row.applications ?? 0),
    confirmed: Number(row.confirmed ?? row.confirmedAdmissions ?? 0),
    conversion: row.conversionRate,
  }));
  const max = Math.max(...parsed.map((row) => Math.max(row.leads, row.applications, row.confirmed)), 1);

  return (
    <ul className="m-0 grid gap-2 p-0">
      {parsed.map((row) => (
        <li key={row.id || row.name} className="list-none">
          <ClickableSurface href={hrefForProgramme(row.id, row.name)} className="p-3">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="m-0 truncate text-[13px] font-semibold text-[var(--issm-ink)]">{row.name}</p>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">
                  {row.leads} leads · {row.applications || "—"} apps · {row.confirmed} confirmed
                  {row.conversion !== null && row.conversion !== undefined
                    ? ` · ${typeof row.conversion === "number" ? `${row.conversion}%` : row.conversion}`
                    : ""}
                </p>
              </div>
              <NavChevron />
            </div>
            <div className="space-y-1">
              <ProgressBar value={(row.leads / max) * 100} tone="navy" />
              <ProgressBar value={(row.confirmed / max) * 100} tone="success" />
            </div>
          </ClickableSurface>
        </li>
      ))}
    </ul>
  );
}

export function CommunicationHealthCard({
  pending,
  failed,
  href,
}: {
  pending: number;
  failed: number;
  href: string;
}) {
  return (
    <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
      <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">Communication automation health</p>
      <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
        Email job queue states — not delivery receipts. WhatsApp analytics appear only when delivery tracking exists.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-[var(--issm-line)] px-3 py-2">
          <p className="m-0 text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">Email pending</p>
          <p className="m-0 mt-1 text-[22px] font-bold tabular-nums">{pending}</p>
        </div>
        <div className="rounded-lg border border-[var(--issm-line)] px-3 py-2">
          <p className="m-0 text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">Failed (7 days)</p>
          <p className="m-0 mt-1 text-[22px] font-bold tabular-nums">{failed}</p>
        </div>
      </div>
      <div className="mt-3">
        <Link href={href} className="text-[13px] font-semibold text-[var(--issm-navy)] no-underline hover:underline">
          Open automation operations
        </Link>
      </div>
    </div>
  );
}
