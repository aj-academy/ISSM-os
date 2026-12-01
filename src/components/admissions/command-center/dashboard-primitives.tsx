import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Section wrapper with consistent title hierarchy. */
export function DashboardSection({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-3", className)} aria-label={title}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="m-0 text-[length:var(--issm-adm-section)] font-bold tracking-tight text-[var(--issm-ink)]">
            {title}
          </h2>
          {description ? (
            <p className="m-0 mt-0.5 max-w-3xl text-[length:var(--issm-adm-meta)] text-[var(--issm-muted)]">
              {description}
            </p>
          ) : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Entire-surface clickable card with hover/focus/pressed affordances. */
export function ClickableSurface({
  href,
  children,
  className,
  ariaLabel,
  "data-testid": dataTestId,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  "data-testid"?: string;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-label={ariaLabel}
      data-testid={dataTestId}
      className={cn(
        "issm-adm-focus-ring group relative block min-h-[44px] rounded-2xl border border-[var(--issm-line)] bg-[var(--issm-surface)] no-underline shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition duration-150 ease-out",
        "hover:-translate-y-0.5 hover:border-[var(--issm-navy)]/30 hover:shadow-[0_8px_20px_rgba(15,23,42,0.06)]",
        "active:translate-y-0 active:shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--issm-brand)]",
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function NavChevron({ className }: { className?: string }) {
  return (
    <ChevronRight
      className={cn(
        "h-4 w-4 shrink-0 text-[var(--issm-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--issm-brand)]",
        className,
      )}
      aria-hidden
    />
  );
}

/** Horizontal progress bar (0–100) — modal track, ticks, shiny fill to the end. */
export function ProgressBar({
  value,
  tone = "brand",
  size = "md",
  showTicks = true,
  className,
  trackClassName,
}: {
  value: number;
  tone?: "brand" | "navy" | "success" | "warning" | "neutral";
  size?: "md" | "lg";
  showTicks?: boolean;
  className?: string;
  trackClassName?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const complete = clamped >= 99.5;
  const fillTone = tone === "success" ? "success" : tone;

  return (
    <div
      className={cn("issm-adm-progress-track w-full", className, trackClassName)}
      data-size={size}
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {showTicks ? <span className="issm-adm-progress-ticks" aria-hidden /> : null}
      <div
        className="issm-adm-progress-fill"
        data-tone={fillTone === "success" ? undefined : fillTone}
        data-complete={complete ? "true" : undefined}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

/** Simple vertical bar chart for pipeline stock comparisons. */
export function BarChart({
  bars,
  height = 160,
  "aria-label": ariaLabel = "Bar chart",
}: {
  bars: Array<{ label: string; value: number; color: string; href?: string }>;
  height?: number;
  "aria-label"?: string;
}) {
  const max = Math.max(...bars.map((bar) => Math.max(0, bar.value)), 1);

  return (
    <div className="w-full" role="img" aria-label={ariaLabel}>
      <div className="flex items-end justify-around gap-3 px-1" style={{ height }}>
        {bars.map((bar) => {
          const pctHeight = Math.max(4, (Math.max(0, bar.value) / max) * 100);
          const column = (
            <div className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
              <span className="text-[12px] font-bold tabular-nums text-[var(--issm-ink)]">
                {bar.value}
              </span>
              <div className="relative flex w-full max-w-[3.25rem] flex-1 items-end">
                <div
                  className="relative w-full overflow-hidden rounded-t-[2px] border border-[var(--issm-line)] border-b-0"
                  style={{
                    height: `${pctHeight}%`,
                    background: `linear-gradient(180deg, rgba(255,255,255,0.35), transparent 40%), ${bar.color}`,
                    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35)",
                  }}
                  title={`${bar.label}: ${bar.value}`}
                />
              </div>
              <span className="line-clamp-2 min-h-[2.4em] text-center text-[11px] font-medium leading-tight text-[var(--issm-muted)]">
                {bar.label}
              </span>
            </div>
          );
          if (!bar.href) {
            return (
              <div key={bar.label} className="min-w-0 flex-1">
                {column}
              </div>
            );
          }
          return (
            <Link
              key={bar.label}
              href={bar.href}
              prefetch={false}
              className="min-w-0 flex-1 no-underline transition hover:opacity-90"
            >
              {column}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/** Compact SVG progress ring. */
export function ProgressRing({
  value,
  size = 44,
  stroke = 4,
  tone = "brand",
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  tone?: "brand" | "navy" | "success" | "warning" | "neutral";
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;
  const color =
    tone === "success"
      ? "var(--issm-green)"
      : tone === "warning"
        ? "var(--issm-amber)"
        : tone === "navy"
          ? "var(--issm-navy)"
          : tone === "neutral"
            ? "var(--issm-muted)"
            : "var(--issm-brand)";

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden={!label} aria-label={label}>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="var(--issm-bg)"
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

/** Simple donut or full pie chart from labeled numeric segments. */
export function DonutChart({
  segments,
  size = 140,
  thickness = 18,
  variant = "donut",
  centerLabel,
  centerValue,
  "aria-label": ariaLabel = "Distribution chart",
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  size?: number;
  thickness?: number;
  /** `pie` fills the disk; `donut` keeps a hollow center. */
  variant?: "donut" | "pie";
  centerLabel?: string;
  centerValue?: string | number;
  "aria-label"?: string;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const strokeWidth = variant === "pie" ? size / 2 : thickness;
  const radius = variant === "pie" ? size / 4 : (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;

  if (total <= 0) {
    return (
      <div
        className="flex items-center justify-center text-[13px] text-[var(--issm-muted)]"
        style={{ width: size, height: size }}
      >
        No data yet
      </div>
    );
  }

  const arcs: Array<{
    label: string;
    value: number;
    color: string;
    length: number;
    dashoffset: number;
  }> = [];
  {
    let prior = 0;
    for (const segment of segments) {
      const value = Math.max(0, segment.value);
      if (value === 0) continue;
      const length = (value / total) * circumference;
      arcs.push({
        label: segment.label,
        value,
        color: segment.color,
        length,
        dashoffset: -prior,
      });
      prior += length;
    }
  }

  const showCenter = centerLabel || centerValue !== undefined;

  return (
    <div className="relative mx-auto shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={ariaLabel}>
        {arcs.map((arc) => (
          <circle
            key={arc.label}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={arc.color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${arc.length} ${circumference - arc.length}`}
            strokeDashoffset={arc.dashoffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            aria-label={`${arc.label}: ${arc.value}`}
          >
            <title>{`${arc.label}: ${arc.value} (${Math.round((arc.value / total) * 100)}%)`}</title>
          </circle>
        ))}
        {variant === "pie" && showCenter ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={size * 0.16}
            fill="white"
            stroke="rgba(255,255,255,0.92)"
            strokeWidth={2}
          />
        ) : null}
      </svg>
      {showCenter ? (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {centerValue !== undefined ? (
            <span
              className={cn(
                "font-bold tabular-nums leading-none text-[var(--issm-ink)]",
                variant === "pie" ? "text-[15px] sm:text-[16px]" : "text-[20px]",
              )}
            >
              {centerValue}
            </span>
          ) : null}
          {centerLabel ? (
            <span
              className={cn(
                "font-medium text-[var(--issm-muted)]",
                variant === "pie" ? "mt-0.5 text-[9px]" : "mt-1 text-[11px]",
              )}
            >
              {centerLabel}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const SOURCE_COLORS = [
  "var(--issm-navy)",
  "var(--issm-brand)",
  "#3b82f6",
  "#0f766e",
  "#b45309",
  "#64748b",
  "#7c3aed",
  "#be123c",
];

export function sourceColorAt(index: number) {
  return SOURCE_COLORS[index % SOURCE_COLORS.length]!;
}

/** Compact sparkline for executive KPI cards. */
export function Sparkline({
  values,
  width = 72,
  height = 28,
  color = "var(--issm-navy)",
  className,
}: {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
  className?: string;
}) {
  const series = values.length > 1 ? values : [0, ...(values[0] != null ? [values[0]] : [0])];
  const max = Math.max(...series, 1);
  const min = Math.min(...series, 0);
  const span = Math.max(max - min, 1);
  const points = series
    .map((value, index) => {
      const x = (index / Math.max(series.length - 1, 1)) * width;
      const y = height - ((value - min) / span) * (height - 4) - 2;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("overflow-visible", className)}
      aria-hidden
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
        opacity={0.9}
      />
    </svg>
  );
}

/** Multi-series line chart for admissions growth. */
export function LineChart({
  series,
  height = 220,
  "aria-label": ariaLabel = "Line chart",
}: {
  series: Array<{
    key: string;
    label: string;
    color: string;
    points: Array<{ key: string; label: string; value: number }>;
  }>;
  height?: number;
  "aria-label"?: string;
}) {
  const labels = series[0]?.points ?? [];
  if (labels.length === 0 || series.every((row) => row.points.every((p) => p.value === 0))) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-4 py-12 text-center text-[13px] text-[var(--issm-muted)]">
        No growth activity in this range.
      </div>
    );
  }

  const width = 640;
  const padX = 12;
  const padY = 16;
  const chartW = width - padX * 2;
  const chartH = height - padY * 2;
  const max = Math.max(...series.flatMap((row) => row.points.map((p) => p.value)), 1);
  const xAt = (index: number) =>
    padX + (index / Math.max(labels.length - 1, 1)) * chartW;
  const yAt = (value: number) => padY + chartH - (value / max) * chartH;

  return (
    <div className="w-full" role="img" aria-label={ariaLabel}>
      <ul className="m-0 mb-3 flex flex-wrap gap-3 p-0">
        {series.map((row) => (
          <li key={row.key} className="list-none flex items-center gap-1.5 text-[12px] text-[var(--issm-ink)]">
            <span className="h-2 w-2 rounded-full" style={{ background: row.color }} aria-hidden />
            {row.label}
          </li>
        ))}
      </ul>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-[220px] w-full overflow-visible">
        {[0.25, 0.5, 0.75, 1].map((tick) => (
          <line
            key={tick}
            x1={padX}
            x2={width - padX}
            y1={yAt(max * tick)}
            y2={yAt(max * tick)}
            stroke="var(--issm-line)"
            strokeDasharray="4 4"
          />
        ))}
        {series.map((row) => {
          const path = row.points
            .map((point, index) => `${index === 0 ? "M" : "L"} ${xAt(index)} ${yAt(point.value)}`)
            .join(" ");
          return (
            <g key={row.key}>
              <path d={path} fill="none" stroke={row.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              {row.points.map((point, index) => (
                <circle
                  key={`${row.key}-${point.key}`}
                  cx={xAt(index)}
                  cy={yAt(point.value)}
                  r={3}
                  fill="white"
                  stroke={row.color}
                  strokeWidth="2"
                >
                  <title>{`${point.label}: ${row.label} ${point.value}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between gap-2 overflow-hidden px-1">
        {labels.map((point, index) =>
          index === 0 || index === labels.length - 1 || index % Math.ceil(labels.length / 6) === 0 ? (
            <span key={point.key} className="truncate text-[10px] text-[var(--issm-muted)]">
              {point.label}
            </span>
          ) : (
            <span key={point.key} className="w-0 overflow-hidden" aria-hidden />
          ),
        )}
      </div>
    </div>
  );
}

/** Premium analytics card shell. */
export function AnalyticsCard({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 shadow-[var(--issm-shadow-soft)] sm:p-4",
        className,
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-[14px] font-bold text-[var(--issm-ink)]">{title}</h3>
        {action}
      </div>
      <div className="min-h-0 min-w-0 flex-1">{children}</div>
    </section>
  );
}
