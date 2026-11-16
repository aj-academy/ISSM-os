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
        "issm-adm-focus-ring group relative block min-h-[44px] rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] no-underline shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition duration-150 ease-out",
        "hover:-translate-y-0.5 hover:border-[var(--issm-brand)]/40 hover:shadow-[0_8px_20px_rgba(15,23,42,0.06)]",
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

/** Horizontal progress bar (0–100). */
export function ProgressBar({
  value,
  tone = "brand",
  className,
  trackClassName,
}: {
  value: number;
  tone?: "brand" | "navy" | "success" | "warning" | "neutral";
  className?: string;
  trackClassName?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const fill =
    tone === "success"
      ? "bg-[var(--issm-green)]"
      : tone === "warning"
        ? "bg-[var(--issm-amber)]"
        : tone === "navy"
          ? "bg-[var(--issm-navy)]"
          : tone === "neutral"
            ? "bg-[var(--issm-muted)]"
            : "bg-[var(--issm-brand)]";

  return (
    <div
      className={cn("h-2 overflow-hidden rounded-full bg-[var(--issm-bg)]", trackClassName, className)}
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={cn("h-full rounded-full transition-[width]", fill)} style={{ width: `${clamped}%` }} />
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

/** Simple donut chart from labeled numeric segments. */
export function DonutChart({
  segments,
  size = 140,
  thickness = 18,
  centerLabel,
  centerValue,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string | number;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;

  if (total <= 0) {
    return (
      <div className="flex h-[140px] items-center justify-center text-[13px] text-[var(--issm-muted)]">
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

  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Lead source distribution">
        {arcs.map((arc) => (
          <circle
            key={arc.label}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={arc.color}
            strokeWidth={thickness}
            strokeDasharray={`${arc.length} ${circumference - arc.length}`}
            strokeDashoffset={arc.dashoffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            aria-label={`${arc.label}: ${arc.value}`}
          />
        ))}
      </svg>
      {(centerLabel || centerValue !== undefined) && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {centerValue !== undefined ? (
            <span className="text-[20px] font-bold tabular-nums text-[var(--issm-ink)]">{centerValue}</span>
          ) : null}
          {centerLabel ? (
            <span className="text-[11px] font-medium text-[var(--issm-muted)]">{centerLabel}</span>
          ) : null}
        </div>
      )}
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
