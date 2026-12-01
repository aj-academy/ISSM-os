import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Sparkline } from "@/components/admissions/command-center/dashboard-primitives";
import type { PeriodDelta } from "@/lib/admissions/dashboard-intelligence";
import { cn } from "@/lib/utils";

const TONE_STYLES = {
  navy: {
    iconBg: "bg-gradient-to-br from-[#18265b] to-[#31427a] text-white shadow-[0_6px_14px_rgba(24,38,91,0.28)]",
    spark: "var(--issm-navy)",
    ring: "shadow-[0_8px_20px_rgba(24,38,91,0.08)]",
  },
  blue: {
    iconBg: "bg-gradient-to-br from-[#2563eb] to-[#60a5fa] text-white shadow-[0_6px_14px_rgba(37,99,235,0.28)]",
    spark: "#3b82f6",
    ring: "shadow-[0_8px_20px_rgba(37,99,235,0.08)]",
  },
  green: {
    iconBg: "bg-gradient-to-br from-[#15805d] to-[#34d399] text-white shadow-[0_6px_14px_rgba(21,128,93,0.28)]",
    spark: "var(--issm-green)",
    ring: "shadow-[0_8px_20px_rgba(21,128,93,0.08)]",
  },
  orange: {
    iconBg: "bg-gradient-to-br from-[#c27803] to-[#f59e0b] text-white shadow-[0_6px_14px_rgba(194,120,3,0.28)]",
    spark: "var(--issm-amber)",
    ring: "shadow-[0_8px_20px_rgba(194,120,3,0.08)]",
  },
  red: {
    iconBg: "bg-gradient-to-br from-[#c43d4b] to-[#fb7185] text-white shadow-[0_6px_14px_rgba(196,61,75,0.28)]",
    spark: "var(--issm-danger)",
    ring: "shadow-[0_8px_20px_rgba(196,61,75,0.08)]",
  },
  purple: {
    iconBg: "bg-gradient-to-br from-[#7c3aed] to-[#a78bfa] text-white shadow-[0_6px_14px_rgba(124,58,237,0.28)]",
    spark: "#7c3aed",
    ring: "shadow-[0_8px_20px_rgba(124,58,237,0.08)]",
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
        "flex h-full min-h-[5.5rem] flex-col rounded-2xl border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3.5 py-3 transition duration-150",
        styles.ring,
        href && "hover:-translate-y-0.5 hover:border-[var(--issm-navy)]/20",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn("inline-flex h-8 w-8 items-center justify-center rounded-xl", styles.iconBg)}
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

      <p className="m-0 mt-2.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <div className="mt-1 flex items-end justify-between gap-2">
        <p className="m-0 text-[24px] font-bold tabular-nums leading-none text-[var(--issm-ink)]">
          {display}
        </p>
        {sparkline.length > 1 ? (
          <Sparkline values={sparkline} color={styles.spark} width={56} height={22} />
        ) : null}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        {deltaLabel ? (
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
              (pct ?? 0) > 0
                ? "bg-[rgba(21,128,93,0.12)] text-[var(--issm-green)]"
                : (pct ?? 0) < 0
                  ? "bg-[rgba(196,61,75,0.12)] text-[var(--issm-danger)]"
                  : "bg-[var(--issm-bg)] text-[var(--issm-muted)]",
            )}
          >
            {deltaLabel}
          </span>
        ) : (
          <span className="truncate text-[11px] text-[var(--issm-muted)]">{hint ?? " "}</span>
        )}
        {deltaLabel && hint ? (
          <span className="truncate text-[10px] text-[var(--issm-muted)]">{hint}</span>
        ) : null}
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
