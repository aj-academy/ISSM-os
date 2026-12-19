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
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const showHeader = Boolean(title || description || action);
  return (
    <section className={cn("space-y-3", className)} aria-label={title || undefined}>
      {showHeader ? (
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            {title ? (
              <h2 className="m-0 text-[length:var(--issm-adm-section)] font-bold tracking-tight text-[var(--issm-ink)]">
                {title}
              </h2>
            ) : null}
            {description ? (
              <p className="m-0 mt-0.5 max-w-3xl text-[length:var(--issm-adm-meta)] text-[var(--issm-muted)]">
                {description}
              </p>
            ) : null}
          </div>
          {action}
        </div>
      ) : null}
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
  tone: _tone = "brand",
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

  return (
    <div
      className={cn("issm-adm-progress-track w-full", className, trackClassName)}
      data-size={size}
      data-tone="brand"
      data-variant="dashboard"
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {showTicks ? <span className="issm-adm-progress-ticks" aria-hidden /> : null}
      <div
        className="issm-adm-progress-fill"
        data-tone="brand"
        data-complete={complete ? "true" : undefined}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

function niceAxisMax(rawMax: number) {
  if (rawMax <= 0) return 10;
  const exp = Math.floor(Math.log10(rawMax));
  const magnitude = 10 ** exp;
  const normalized = rawMax / magnitude;
  const nice =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return nice * magnitude;
}

function axisTicks(axisMax: number, count = 5): number[] {
  const step = axisMax / count;
  return Array.from({ length: count + 1 }, (_, index) => Math.round(step * index));
}

/** Classic vertical column chart (Y ticks + solid bars + category labels). */
export function BarChart({
  bars,
  height = 220,
  "aria-label": ariaLabel = "Bar chart",
}: {
  bars: Array<{ label: string; value: number; color: string; href?: string }>;
  height?: number;
  "aria-label"?: string;
}) {
  const values = bars.map((bar) => Math.max(0, bar.value));
  const axisMax = niceAxisMax(Math.max(...values, 1));
  const ticks = axisTicks(axisMax);
  const plotH = Math.max(168, height - 36);

  return (
    <div className="w-full min-w-0" role="img" aria-label={ariaLabel}>
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-1 sm:grid-cols-[2.75rem_minmax(0,1fr)]">
        <div
          className="relative flex flex-col justify-between py-0.5 pr-1 text-right"
          style={{ height: plotH }}
          aria-hidden
        >
          {[...ticks].reverse().map((tick) => (
            <span
              key={tick}
              className="text-[10px] tabular-nums leading-none text-[var(--issm-muted)]"
            >
              {tick}
            </span>
          ))}
        </div>

        <div className="min-w-0">
          <div
            className="relative flex items-end justify-around gap-3 border-b border-l border-[#9aa3b2] px-3 pt-5 sm:gap-5 sm:px-5"
            style={{ height: plotH }}
          >
            {ticks.slice(1).map((tick) => (
              <span
                key={`tick-${tick}`}
                className="pointer-events-none absolute left-0 h-px w-1.5 bg-[#9aa3b2]"
                style={{ bottom: `${(tick / axisMax) * 100}%` }}
                aria-hidden
              />
            ))}

            {bars.map((bar) => {
              const value = Math.max(0, bar.value);
              const pct = axisMax > 0 ? (value / axisMax) * 100 : 0;
              const column = (
                <div
                  className="relative w-full max-w-[2.75rem] sm:max-w-[3.25rem]"
                  style={{
                    height: `${Math.max(pct, value > 0 ? 1 : 0)}%`,
                    minHeight: value > 0 ? 4 : 0,
                  }}
                  title={`${bar.label}: ${value}`}
                >
                  <span
                    className="absolute -top-5 left-1/2 z-[1] -translate-x-1/2 text-[11px] font-bold tabular-nums leading-none sm:text-[12px]"
                    style={{ color: bar.color }}
                  >
                    {value}
                  </span>
                  <div className="h-full w-full" style={{ backgroundColor: bar.color }} />
                </div>
              );

              if (!bar.href) {
                return (
                  <div
                    key={bar.label}
                    className="flex h-full min-w-0 flex-1 items-end justify-center"
                  >
                    {column}
                  </div>
                );
              }

              return (
                <Link
                  key={bar.label}
                  href={bar.href}
                  prefetch={false}
                  className="flex h-full min-w-0 flex-1 items-end justify-center no-underline transition hover:opacity-90"
                >
                  {column}
                </Link>
              );
            })}
          </div>

          <div className="mt-2 flex justify-around gap-3 px-3 sm:gap-5 sm:px-5">
            {bars.map((bar) => (
              <span
                key={`${bar.label}-caption`}
                className="min-w-0 flex-1 truncate text-center text-[11px] font-medium text-[var(--issm-ink)]"
                title={bar.label}
              >
                {bar.label}
              </span>
            ))}
          </div>
        </div>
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
  showPercentLabels = false,
  "aria-label": ariaLabel = "Distribution chart",
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  size?: number;
  thickness?: number;
  /** `pie` fills the disk; `donut` keeps a hollow center. */
  variant?: "donut" | "pie";
  centerLabel?: string;
  centerValue?: string | number;
  /** Draw readable % labels around the outer ring (skips slices under 4%). */
  showPercentLabels?: boolean;
  "aria-label"?: string;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  // Donut: keep a wide hollow center. Pie: thicker fill with room for center copy.
  const strokeWidth =
    variant === "pie" ? Math.max(28, Math.round(size * 0.28)) : Math.max(18, thickness);
  const radius =
    variant === "pie" ? (size - strokeWidth) / 2 : (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const cx = size / 2;
  const cy = size / 2;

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
    percent: number;
    midAngleRad: number;
  }> = [];
  {
    let prior = 0;
    for (const segment of segments) {
      const value = Math.max(0, segment.value);
      if (value === 0) continue;
      const length = (value / total) * circumference;
      const startFraction = prior / circumference;
      const midFraction = startFraction + value / total / 2;
      // Chart starts at 12 o'clock (after -90° rotation).
      const midAngleRad = midFraction * Math.PI * 2 - Math.PI / 2;
      arcs.push({
        label: segment.label,
        value,
        color: segment.color,
        length,
        dashoffset: -prior,
        percent: Math.round((value / total) * 100),
        midAngleRad,
      });
      prior += length;
    }
  }

  const showCenter = centerLabel || centerValue !== undefined;
  const labelRadius = radius + strokeWidth / 2 + (showPercentLabels ? 14 : 0);
  const svgPad = showPercentLabels ? 28 : 0;
  const svgSize = size + svgPad * 2;

  return (
    <div
      className="relative mx-auto shrink-0"
      style={{ width: svgSize, height: svgSize }}
    >
      <svg
        width={svgSize}
        height={svgSize}
        viewBox={`0 0 ${svgSize} ${svgSize}`}
        role="img"
        aria-label={ariaLabel}
      >
        <g transform={`translate(${svgPad} ${svgPad})`}>
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="var(--issm-line)"
            strokeWidth={strokeWidth}
            opacity={0.55}
          />
          {arcs.map((arc) => (
            <circle
              key={arc.label}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={arc.color}
              strokeWidth={strokeWidth}
              strokeLinecap="butt"
              strokeDasharray={`${arc.length} ${circumference - arc.length}`}
              strokeDashoffset={arc.dashoffset}
              transform={`rotate(-90 ${cx} ${cy})`}
              aria-label={`${arc.label}: ${arc.value} (${arc.percent}%)`}
            >
              <title>{`${arc.label}: ${arc.value} (${arc.percent}%)`}</title>
            </circle>
          ))}
          {showPercentLabels
            ? arcs
                .filter((arc) => arc.percent >= 4)
                .map((arc) => {
                  const x = cx + Math.cos(arc.midAngleRad) * labelRadius;
                  const y = cy + Math.sin(arc.midAngleRad) * labelRadius;
                  return (
                    <text
                      key={`${arc.label}-pct`}
                      x={x}
                      y={y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="fill-[var(--issm-ink)]"
                      style={{ fontSize: 11, fontWeight: 700 }}
                    >
                      {arc.percent}%
                    </text>
                  );
                })
            : null}
        </g>
      </svg>
      {showCenter ? (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          {centerValue !== undefined ? (
            <span className="text-[22px] font-bold tabular-nums leading-none text-[var(--issm-navy)] sm:text-[26px]">
              {centerValue}
            </span>
          ) : null}
          {centerLabel ? (
            <span className="mt-1.5 max-w-[7.5rem] text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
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
  "var(--issm-blue)",
  "var(--issm-brand)",
  "var(--issm-green)",
  "var(--issm-amber)",
  "var(--issm-danger)",
  "#4b6cb7",
  "#0f766e",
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
