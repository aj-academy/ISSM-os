import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Sparkline } from "@/components/admissions/command-center/dashboard-primitives";
import type { PeriodDelta } from "@/lib/admissions/dashboard-intelligence";
import { cn } from "@/lib/utils";

const TONE_STYLES = {
  navy: {
    accent: "border-l-[var(--issm-navy)]",
    icon: "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-navy)]",
    spark: "var(--issm-navy)",
    value: "text-[var(--issm-navy)]",
  },
  blue: {
    accent: "border-l-[#2563eb]",
    icon: "border-[rgba(37,99,235,0.25)] bg-[rgba(37,99,235,0.08)] text-[#2563eb]",
    spark: "#3b82f6",
    value: "text-[#2563eb]",
  },
  green: {
    accent: "border-l-[var(--issm-green)]",
    icon: "border-[rgba(21,128,93,0.25)] bg-[rgba(21,128,93,0.08)] text-[var(--issm-green)]",
    spark: "var(--issm-green)",
    value: "text-[var(--issm-green)]",
  },
  orange: {
    accent: "border-l-[var(--issm-amber)]",
    icon: "border-[rgba(194,120,3,0.25)] bg-[rgba(194,120,3,0.08)] text-[var(--issm-amber)]",
    spark: "var(--issm-amber)",
    value: "text-[var(--issm-amber)]",
  },
  red: {
    accent: "border-l-[var(--issm-danger)]",
    icon: "border-[rgba(196,61,75,0.25)] bg-[rgba(196,61,75,0.08)] text-[var(--issm-danger)]",
    spark: "var(--issm-danger)",
    value: "text-[var(--issm-danger)]",
  },
  purple: {
    accent: "border-l-[#7c3aed]",
    icon: "border-[rgba(124,58,237,0.25)] bg-[rgba(124,58,237,0.08)] text-[#7c3aed]",
    spark: "#7c3aed",
    value: "text-[#7c3aed]",
  },
} as const;

export function ExecutiveKPICard({
  label,
  value,
  href,
  icon,
  tone = "navy",
  delta,
  sparkline = [],
  hint,
  "data-testid": dataTestId,
}: {
  label: string;
  value: number | string | null | undefined;
  href?: string;
  icon: ReactNode;
  tone?: keyof typeof TONE_STYLES;
  delta?: PeriodDelta | null;
  sparkline?: number[];
  hint?: string;
  "data-testid"?: string;
}) {
  const styles = TONE_STYLES[tone];
  const display = value === null || value === undefined ? "—" : value;
  const pct = delta?.available ? delta.percentChange : null;
  const deltaLabel =
    pct === null || pct === undefined ? null : `${pct > 0 ? "+" : ""}${pct}%`;

  const body = (
    <div
      className={cn(
        "flex h-full min-h-[6.25rem] flex-col rounded-[2px] border border-[var(--issm-line)] border-l-4 bg-[var(--issm-surface)] px-3 py-3 shadow-[var(--issm-shadow-soft)] transition",
        styles.accent,
        href && "hover:border-[var(--issm-navy)]/30 hover:shadow-[0_6px_16px_rgba(15,23,42,0.06)]",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "inline-flex h-8 w-8 items-center justify-center rounded-[2px] border",
            styles.icon,
          )}
          aria-hidden
        >
          {icon}
        </span>
        {href ? (
          <ChevronRight
            className="h-3.5 w-3.5 text-[var(--issm-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--issm-navy)]"
            aria-hidden
          />
        ) : null}
      </div>

      <p className="m-0 mt-2.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className={cn("m-0 text-[1.5rem] font-bold tabular-nums leading-none", styles.value)}>
          {display}
        </p>
        {sparkline.length > 1 ? (
          <Sparkline values={sparkline} color={styles.spark} width={56} height={22} />
        ) : null}
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
        {deltaLabel ? (
          <span
            className={cn(
              "rounded-[2px] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
              (pct ?? 0) > 0
                ? "bg-[rgba(21,128,93,0.12)] text-[var(--issm-green)]"
                : (pct ?? 0) < 0
                  ? "bg-[rgba(196,61,75,0.12)] text-[var(--issm-danger)]"
                  : "bg-[var(--issm-bg)] text-[var(--issm-muted)]",
            )}
          >
            {deltaLabel}
          </span>
        ) : null}
        <span className="min-w-0 truncate text-[11px] leading-snug text-[var(--issm-muted)]">
          {hint ?? " "}
        </span>
      </div>
    </div>
  );

  if (!href) return body;
  return (
    <Link
      href={href}
      prefetch={false}
      aria-label={`${label}: ${display}`}
      data-testid={dataTestId}
      className="group block h-full no-underline"
    >
      {body}
    </Link>
  );
}
