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

export function DashboardDataState({ unavailable = false }: { unavailable?: boolean }) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)]/40 px-4 py-8 text-center text-[13px] text-[var(--issm-muted)]">
      {unavailable ? "Data unavailable" : "No data available"}
    </div>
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
    return <DashboardDataState unavailable={!complete} />;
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
  if (eligibleApplicationCount === null && rows.length === 0 && !truncated) {
    return <DashboardDataState unavailable />;
  }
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
        <DashboardDataState />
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
    accent: "border-l-[var(--issm-danger)]",
    value: "text-[var(--issm-danger)]",
  },
  warning: {
    badge: "bg-[rgba(194,120,3,0.12)] text-[var(--issm-amber)]",
    accent: "border-l-[var(--issm-amber)]",
    value: "text-[var(--issm-amber)]",
  },
  info: {
    badge: "bg-[rgba(37,99,235,0.12)] text-[#2563eb]",
    accent: "border-l-[var(--issm-navy)]",
    value: "text-[var(--issm-navy)]",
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
      <div className="rounded-[2px] border border-[var(--issm-green)]/25 bg-[rgba(21,128,93,0.06)] px-4 py-6 text-center text-[13px] text-[var(--issm-muted)]">
        No operational alerts right now.
      </div>
    );
  }
  const colClass =
    items.length >= 5
      ? "lg:grid-cols-5"
      : items.length === 4
        ? "lg:grid-cols-4"
        : items.length === 3
          ? "lg:grid-cols-3"
          : "lg:grid-cols-2";

  return (
    <ul
      className={cn(
        "m-0 grid grid-cols-2 gap-2 p-0 sm:grid-cols-3",
        colClass,
      )}
      data-testid="needs-attention-row"
    >
      {items.map((item) => {
        const tone = RISK_TONES[item.severity] ?? RISK_TONES.info;
        const active = item.count > 0;
        return (
          <li key={item.key} className="list-none min-w-0">
            <ClickableSurface
              href={linkTo(item.href)}
              data-testid="operational-alert"
              className={cn(
                "flex h-full min-h-[6.25rem] flex-col border border-[var(--issm-line)] border-l-4 bg-[var(--issm-surface)] px-3 py-3 shadow-[var(--issm-shadow-soft)] transition hover:border-[var(--issm-navy)]/30 hover:shadow-[0_6px_16px_rgba(15,23,42,0.06)]",
                "rounded-[2px]",
                tone.accent,
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="m-0 min-w-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  {item.label}
                </p>
                <span
                  className={cn(
                    "shrink-0 rounded-[2px] px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                    active ? tone.badge : "bg-[var(--issm-bg)] text-[var(--issm-muted)]",
                  )}
                >
                  {item.severity === "urgent" && active ? "Urgent" : active ? "Open" : "Clear"}
                </span>
              </div>
              <p
                className={cn(
                  "m-0 mt-2 text-[1.5rem] font-bold tabular-nums leading-none",
                  active ? tone.value : "text-[var(--issm-ink)]",
                )}
              >
                {item.count}
              </p>
              <p className="m-0 mt-auto pt-2 line-clamp-2 text-[11px] leading-snug text-[var(--issm-muted)]">
                {item.hint}
              </p>
            </ClickableSurface>
          </li>
        );
      })}
    </ul>
  );
}

/** Soft palette matching labelled pie chart reference (outside labels + leader lines). */
const DISTRIBUTION_PIE_COLORS = [
  "#2f4b8f",
  "#e08a3c",
  "#5f8f4a",
  "#4a9a96",
  "#d45d5d",
  "#d4a017",
  "#6b7fd7",
  "#c36b9a",
  "#3d8b6e",
  "#b86b3d",
  "#5a7a9a",
  "#8a6bb8",
];

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function pieSlicePath(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
) {
  const start = polarToCartesian(cx, cy, radius, endAngle);
  const end = polarToCartesian(cx, cy, radius, startAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M ${cx} ${cy}`,
    `L ${start.x} ${start.y}`,
    `A ${radius} ${radius} 0 ${largeArc} 0 ${end.x} ${end.y}`,
    "Z",
  ].join(" ");
}

function shortenPieLabel(label: string, max = 22) {
  const trimmed = label.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function formatPiePercent(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

type PieLabelSide = "left" | "right";

function resolveLabelPositions(
  entries: Array<{ key: string; midAngle: number; preferredY: number }>,
  cy: number,
  minGap: number,
) {
  const bySide: Record<PieLabelSide, typeof entries> = { left: [], right: [] };
  for (const entry of entries) {
    const side: PieLabelSide = entry.midAngle <= 180 ? "right" : "left";
    bySide[side].push(entry);
  }

  const placed = new Map<string, number>();
  for (const side of ["left", "right"] as const) {
    const group = [...bySide[side]].sort((a, b) => a.preferredY - b.preferredY);
    let lastY = Number.NEGATIVE_INFINITY;
    for (const entry of group) {
      let y = entry.preferredY;
      if (y - lastY < minGap) y = lastY + minGap;
      placed.set(entry.key, y);
      lastY = y;
    }
    // Pull cluster back toward pie center if it drifted too far down.
    if (group.length > 0) {
      const firstKey = group[0]!.key;
      const lastKey = group[group.length - 1]!.key;
      const firstY = placed.get(firstKey)!;
      const lastYPlaced = placed.get(lastKey)!;
      const mid = (firstY + lastYPlaced) / 2;
      const shift = cy - mid;
      if (Math.abs(shift) > 1) {
        for (const entry of group) {
          placed.set(entry.key, placed.get(entry.key)! + shift * 0.35);
        }
      }
    }
  }
  return placed;
}

/** Shared labelled pie: outside name + % with short colour leader lines. */
export function DistributionPieChart({
  items,
  subtitle,
  totalLabel = "total",
  ariaLabel = "Distribution pie chart",
  compact = false,
  /** Keep zero-value rows visible (equal slices when every value is 0). */
  includeZeros = false,
}: {
  items: Array<{ key: string; label: string; value: number; href: string }>;
  subtitle: string;
  totalLabel?: string;
  ariaLabel?: string;
  /** Tighter layout for side-by-side cards. */
  compact?: boolean;
  includeZeros?: boolean;
}) {
  const parsed = items
    .map((item) => ({
      ...item,
      label: item.label.trim() || "—",
      value: Math.max(0, item.value),
    }))
    .filter((item) => includeZeros || item.value > 0)
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));

  if (parsed.length === 0) {
    return <DashboardDataState />;
  }

  const total = parsed.reduce((sum, item) => sum + item.value, 0);
  const equalShare = total <= 0;
  const pieBasis = equalShare ? parsed : parsed.filter((item) => item.value > 0);

  const width = compact ? 420 : 520;
  const height = compact ? 260 : 300;
  const cx = width / 2;
  const cy = height / 2;
  const radius = compact ? 72 : 88;
  const leaderInner = radius + 2;
  const leaderOuter = radius + 18;
  const labelGap = 8;
  const labelMinGap = compact ? 28 : 32;

  const rawSlices: Array<{
    key: string;
    label: string;
    value: number;
    href: string;
    color: string;
    startAngle: number;
    endAngle: number;
    midAngle: number;
    percent: number;
    rim: { x: number; y: number };
    elbowPreferred: { x: number; y: number };
    drawSlice: boolean;
    side: PieLabelSide;
  }> = [];
  let cursor = 0;
  for (let index = 0; index < parsed.length; index += 1) {
    const item = parsed[index]!;
    const color = DISTRIBUTION_PIE_COLORS[index % DISTRIBUTION_PIE_COLORS.length]!;
    const inPie = equalShare || item.value > 0;
    const share = !inPie
      ? 0
      : equalShare
        ? 1 / pieBasis.length
        : item.value / total;
    const startAngle = cursor * 360;
    const endAngle = (cursor + share) * 360;
    if (inPie) cursor += share;
    const midAngle = (startAngle + endAngle) / 2;
    const rim = polarToCartesian(cx, cy, leaderInner, midAngle);
    const elbowPreferred = polarToCartesian(cx, cy, leaderOuter, midAngle);
    const percent = equalShare
      ? Math.round((1000 / pieBasis.length)) / 10
      : Math.round((item.value / Math.max(total, 1)) * 1000) / 10;
    rawSlices.push({
      ...item,
      color,
      startAngle,
      endAngle,
      midAngle,
      percent,
      rim,
      elbowPreferred,
      drawSlice: inPie && share > 0,
      side: (midAngle <= 180 ? "right" : "left") as PieLabelSide,
    });
  }

  const labelYs = resolveLabelPositions(
    rawSlices
      .filter((slice) => slice.drawSlice)
      .map((slice) => ({
        key: slice.key,
        midAngle: slice.midAngle,
        preferredY: slice.elbowPreferred.y,
      })),
    cy,
    labelMinGap,
  );

  const slices = rawSlices.map((slice) => {
    const labelY = labelYs.get(slice.key) ?? slice.elbowPreferred.y;
    const elbowX =
      slice.side === "right"
        ? Math.max(slice.elbowPreferred.x, cx + leaderOuter * 0.55)
        : Math.min(slice.elbowPreferred.x, cx - leaderOuter * 0.55);
    const textX =
      slice.side === "right" ? elbowX + labelGap : elbowX - labelGap;
    const percentLabel = equalShare ? "0%" : formatPiePercent(slice.percent);
    return {
      ...slice,
      elbow: { x: elbowX, y: labelY },
      textX,
      labelY,
      displayLabel: shortenPieLabel(slice.label, compact ? 16 : 22),
      percentLabel,
      countLabel: `${slice.value} · ${percentLabel}`,
    };
  });

  const drawn = slices.filter((slice) => slice.drawSlice);

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 truncate text-[12px] text-[var(--issm-muted)]">{subtitle}</p>
        <span className="shrink-0 rounded-[2px] bg-[rgba(24,38,91,0.08)] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[var(--issm-navy)]">
          {equalShare ? 0 : total} {totalLabel}
        </span>
      </div>

      <div
        className={cn(
          "grid items-center gap-3",
          compact ? "grid-cols-1" : "lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]",
        )}
      >
        <div className="mx-auto w-full max-w-[560px]">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full"
            role="img"
            aria-label={ariaLabel}
          >
            {drawn.map((slice) => (
              <g key={slice.key}>
                <a href={slice.href} className="outline-none">
                  <path
                    d={pieSlicePath(cx, cy, radius, slice.startAngle, slice.endAngle)}
                    fill={slice.color}
                    stroke="#ffffff"
                    strokeWidth={3}
                  >
                    <title>{`${slice.label}: ${slice.value} (${slice.percentLabel})`}</title>
                  </path>
                  <path
                    d={`M ${slice.rim.x} ${slice.rim.y} L ${slice.elbow.x} ${slice.elbow.y}`}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={1.5}
                    strokeLinecap="round"
                    aria-hidden
                  />
                  <circle
                    cx={slice.elbow.x}
                    cy={slice.elbow.y}
                    r={1.6}
                    fill={slice.color}
                    aria-hidden
                  />
                  <text
                    x={slice.textX}
                    y={slice.labelY - 6}
                    textAnchor={slice.side === "right" ? "start" : "end"}
                    fill="var(--issm-ink)"
                    style={{ fontSize: compact ? 11 : 12, fontWeight: 700 }}
                  >
                    {slice.displayLabel}
                  </text>
                  <text
                    x={slice.textX}
                    y={slice.labelY + 9}
                    textAnchor={slice.side === "right" ? "start" : "end"}
                    fill="var(--issm-muted)"
                    style={{ fontSize: compact ? 10 : 11, fontWeight: 600 }}
                  >
                    {slice.countLabel}
                  </text>
                </a>
              </g>
            ))}
          </svg>
        </div>

        <ul className="m-0 grid max-h-[16rem] list-none gap-1.5 overflow-auto p-0">
          {drawn.map((slice) => (
            <li key={`${slice.key}-legend`} className="min-w-0">
              <Link
                href={slice.href}
                prefetch={false}
                className="group flex min-w-0 items-center gap-2 no-underline"
              >
                <span
                  className="h-3.5 w-[3px] shrink-0 rounded-full"
                  style={{ backgroundColor: slice.color }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--issm-ink)] group-hover:text-[var(--issm-navy)]">
                  {slice.label}
                </span>
                <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-[var(--issm-muted)]">
                  <span className="font-bold text-[var(--issm-ink)]">{slice.value}</span>
                  <span className="mx-1 text-[var(--issm-line)]" aria-hidden>
                    ·
                  </span>
                  <span className="font-semibold">{slice.percentLabel}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Full pie for integrations / vendors — distinct colours + counts. */
export function SourceConversionChart({
  rows,
  dateRangeLabel,
  hrefForSource,
  compact = false,
}: {
  rows: Array<Record<string, unknown>>;
  dateRangeLabel: string;
  hrefForSource: (source: string, row: Record<string, unknown>) => string;
  compact?: boolean;
}) {
  if (rows.length === 0) {
    return <DashboardDataState />;
  }

  const items = rows
    .map((row) => {
      const source = String(row.source ?? "OTHER").trim() || "OTHER";
      const kind = String(row.kind ?? "").trim().toUpperCase();
      const label =
        String(row.label ?? "").trim() ||
        String(row.source ?? "").trim() ||
        "OTHER";
      const vendorId = typeof row.vendorId === "string" ? row.vendorId : "";
      const integrationId =
        typeof row.integrationId === "string" ? row.integrationId : "";
      const key =
        kind === "VENDOR"
          ? `vendor:${vendorId || source}`
          : `integration:${integrationId || source}`;
      return {
        key,
        label,
        value: Number(row.leads ?? 0),
        href: hrefForSource(source, row),
      };
    })
    .filter((item) => item.value > 0);

  if (items.length === 0) {
    return <DashboardDataState />;
  }

  return (
    <DistributionPieChart
      compact={compact}
      includeZeros={false}
      subtitle={`Integrations & vendors · ${dateRangeLabel}`}
      totalLabel="leads"
      ariaLabel="Lead source pie chart"
      items={items}
    />
  );
}

export function ProgrammeComparisonChart({
  rows,
  hrefForProgramme,
}: {
  rows: Array<Record<string, unknown>>;
  hrefForProgramme: (programmeId: string, programme: string) => string;
}) {
  if (rows.length === 0) {
    return <DashboardDataState />;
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
