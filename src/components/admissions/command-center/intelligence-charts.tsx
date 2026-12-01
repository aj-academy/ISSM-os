import Link from "next/link";
import type { ReactNode } from "react";
import {
  AGING_BUCKET_ORDER,
  type GrowthTrendPoint,
  type LeadRiskItem,
  type PeriodDelta,
  type StageAgingRow,
} from "@/lib/admissions/dashboard-intelligence";
import { AdmissionsStatCard } from "@/components/admissions/ui/stat-card";
import { cn } from "@/lib/utils";
import {
  ClickableSurface,
  LineChart,
  ProgressBar,
  sourceColorAt,
} from "./dashboard-primitives";

const SERIES = [
  { key: "newLeads" as const, label: "Leads", color: "var(--issm-navy)" },
  { key: "submittedApplications" as const, label: "Applications", color: "#3b82f6" },
  { key: "confirmedAdmissions" as const, label: "Confirmed", color: "var(--issm-green)" },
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

/** @deprecated Prefer AdmissionsStatCard — kept as a thin wrapper for older imports/tests. */
export function ExecutiveKpiCard({
  label,
  value,
  hint,
  href,
  delta: _delta,
  kind: _kind,
  tone = "default",
  icon,
}: {
  label: string;
  value: number | string | null | undefined;
  hint?: string;
  href: string;
  delta?: PeriodDelta | null;
  kind?: "stock" | "period" | "cohort";
  tone?: "default" | "brand" | "success" | "warning";
  icon: ReactNode;
}) {
  void _delta;
  void _kind;
  return (
    <AdmissionsStatCard
      label={label}
      value={value}
      hint={hint}
      href={href}
      tone={tone}
      icon={icon}
      data-testid="executive-kpi"
    />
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
      <div className="rounded-2xl border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)]/40 px-4 py-10 text-center text-[13px] text-[var(--issm-muted)]">
        No growth activity in {dateRangeLabel}.
      </div>
    );
  }

  const visible =
    points.length > 30
      ? points.filter((_, i) => i % Math.ceil(points.length / 30) === 0 || i === points.length - 1)
      : points;

  return (
    <div className="min-w-0 overflow-x-auto">
      {!complete ? (
        <p className="m-0 mb-3 rounded-xl border border-[var(--issm-amber)]/40 bg-[var(--issm-amber)]/10 px-3 py-2 text-[12px] text-[var(--issm-ink)]">
          Growth trend may be incomplete for this range.
        </p>
      ) : null}
      <p className="m-0 mb-2 text-[11px] text-[var(--issm-muted)]">
        {dateRangeLabel} · {granularity}
      </p>
      <LineChart
        aria-label="Admissions growth trend"
        series={SERIES.map((series) => ({
          key: series.key,
          label: series.label,
          color: series.color,
          points: visible.map((point) => ({
            key: point.key,
            label: point.label,
            value: point[series.key],
          })),
        }))}
      />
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
                <span className="min-w-0 truncate text-[13px] font-semibold text-[var(--issm-ink)]">
                  {row.stageLabel}
                </span>
                <span className="text-[13px] font-bold tabular-nums">{row.pending}</span>
              </div>
              <div
                className="flex h-3 max-w-full overflow-hidden rounded-full bg-[var(--issm-bg)]"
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

const RISK_TONES = {
  urgent: {
    badge: "bg-[rgba(196,61,75,0.12)] text-[var(--issm-danger)]",
    bar: "bg-[var(--issm-danger)]",
    border: "border-[rgba(196,61,75,0.2)]",
  },
  warning: {
    badge: "bg-[rgba(194,120,3,0.12)] text-[var(--issm-amber)]",
    bar: "bg-[var(--issm-amber)]",
    border: "border-[rgba(194,120,3,0.22)]",
  },
  info: {
    badge: "bg-[rgba(37,99,235,0.12)] text-[#2563eb]",
    bar: "bg-[#2563eb]",
    border: "border-[rgba(37,99,235,0.2)]",
  },
} as const;

export function LeadRiskMonitor({
  items,
  linkTo,
}: {
  items: LeadRiskItem[];
  linkTo: (href: string) => string;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--issm-green)]/25 bg-[rgba(21,128,93,0.06)] px-4 py-6 text-center text-[13px] text-[var(--issm-muted)]">
        No operational alerts right now.
      </div>
    );
  }
  const max = Math.max(...items.map((item) => item.count), 1);
  return (
    <ul className="m-0 grid gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
        const tone = RISK_TONES[item.severity] ?? RISK_TONES.info;
        return (
          <li key={item.key} className="list-none min-w-0">
            <ClickableSurface
              href={linkTo(item.href)}
              data-testid="operational-alert"
              className={cn(
                "overflow-hidden rounded-2xl border px-3.5 py-3 shadow-[0_8px_18px_rgba(24,38,91,0.05)]",
                tone.border,
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">{item.label}</p>
                  <p className="m-0 mt-1 line-clamp-2 text-[11px] text-[var(--issm-muted)]">{item.hint}</p>
                </div>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums", tone.badge)}>
                  {item.count}
                </span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--issm-bg)]">
                <div
                  className={cn("h-full rounded-full", tone.bar)}
                  style={{ width: `${Math.max(8, (item.count / max) * 100)}%` }}
                />
              </div>
            </ClickableSurface>
          </li>
        );
      })}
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
      <div className="rounded-2xl border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]">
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
  const maxLeads = Math.max(...parsed.map((row) => row.leads), 1);
  const totalLeads = parsed.reduce((sum, row) => sum + row.leads, 0);

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 truncate text-[12px] text-[var(--issm-muted)]">{dateRangeLabel}</p>
        <span className="shrink-0 rounded-full bg-[rgba(24,38,91,0.08)] px-2 py-0.5 text-[11px] font-bold text-[var(--issm-navy)]">
          {totalLeads} leads
        </span>
      </div>
      <ul className="m-0 grid gap-2.5 p-0">
        {parsed.map((row, index) => {
          const share = totalLeads > 0 ? Math.round((row.leads / totalLeads) * 1000) / 10 : 0;
          return (
            <li key={row.source} className="list-none min-w-0">
              <ClickableSurface href={hrefForSource(row.source)} className="rounded-2xl px-3 py-2.5">
                <div className="mb-2 flex items-center gap-2">
                  <span
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[10px] font-bold text-white"
                    style={{ background: sourceColorAt(index) }}
                    aria-hidden
                  >
                    {row.source.slice(0, 2)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[13px] font-semibold text-[var(--issm-ink)]">{row.source}</p>
                    <p className="m-0 truncate text-[11px] text-[var(--issm-muted)]">
                      {row.applications} apps · {row.confirmed} confirmed
                    </p>
                  </div>
                  <span className="shrink-0 text-[13px] font-bold tabular-nums text-[var(--issm-ink)]">
                    {row.leads}
                  </span>
                  <span className="w-10 shrink-0 text-right text-[11px] font-semibold tabular-nums text-[var(--issm-muted)]">
                    {share}%
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-[var(--issm-bg)]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(6, (row.leads / maxLeads) * 100)}%`,
                      background: sourceColorAt(index),
                    }}
                  />
                </div>
              </ClickableSurface>
            </li>
          );
        })}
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
      {parsed.map((row, index) => {
        const conversion =
          typeof row.conversion === "number"
            ? row.conversion
            : row.applications > 0
              ? Math.round((row.confirmed / row.applications) * 1000) / 10
              : null;
        return (
          <li key={row.id || row.name} className="list-none min-w-0">
            <ClickableSurface
              href={hrefForProgramme(row.id, row.name)}
              className="rounded-2xl border border-[var(--issm-line)] p-2.5 shadow-[0_8px_18px_rgba(24,38,91,0.04)]"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold text-white shadow-md"
                  style={{ background: sourceColorAt(index) }}
                  aria-hidden
                >
                  {row.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="m-0 min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--issm-ink)]">
                      {row.name}
                    </p>
                    <span className="shrink-0 rounded-full bg-[rgba(21,128,93,0.12)] px-2 py-0.5 text-[11px] font-bold text-[var(--issm-green)]">
                      {conversion == null ? "—" : `${conversion}%`}
                    </span>
                  </div>
                  <p className="m-0 mt-1 truncate text-[11px] text-[var(--issm-muted)]">
                    {row.leads} interested · {row.applications} apps · {row.confirmed} confirmed
                  </p>
                  <div className="mt-2">
                    <ProgressBar value={(row.confirmed / max) * 100} tone="success" size="lg" />
                  </div>
                </div>
              </div>
            </ClickableSurface>
          </li>
        );
      })}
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
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-[rgba(37,99,235,0.18)] bg-[rgba(37,99,235,0.08)] px-3 py-3">
          <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[#2563eb]">Pending</p>
          <p className="m-0 mt-1 text-[22px] font-bold tabular-nums text-[var(--issm-ink)]">{pending}</p>
        </div>
        <div className="rounded-2xl border border-[rgba(196,61,75,0.18)] bg-[rgba(196,61,75,0.08)] px-3 py-3">
          <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-danger)]">Failed</p>
          <p className="m-0 mt-1 text-[22px] font-bold tabular-nums text-[var(--issm-ink)]">{failed}</p>
        </div>
      </div>
      <Link
        href={href}
        className="inline-flex text-[12px] font-semibold text-[var(--issm-navy)] no-underline hover:underline"
      >
        Open automation
      </Link>
    </div>
  );
}
