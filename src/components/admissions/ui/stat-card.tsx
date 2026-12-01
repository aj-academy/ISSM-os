import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { ProgressBar } from "@/components/admissions/command-center/dashboard-primitives";
import { cn } from "@/lib/utils";

function pct(numerator: number, denominator: number) {
  if (!denominator || denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function AdmissionsStatCard({
  label,
  value,
  href,
  hint,
  context,
  tone = "default",
  icon,
  chevron = Boolean(href),
  shareOf,
  className,
  "data-testid": dataTestId,
}: {
  label: string;
  value: number | string | null | undefined;
  href?: string;
  hint?: string;
  /** Optional secondary line under the hint (pipeline context). */
  context?: string;
  tone?: "default" | "brand" | "success" | "warning" | "danger";
  icon?: ReactNode;
  /** Show open affordance when the card is a link (default true when href is set). */
  chevron?: boolean;
  /** When set with a numeric value, shows % of shareOf as a progress bar. */
  shareOf?: number | null;
  className?: string;
  "data-testid"?: string;
}) {
  const toneBorder =
    tone === "brand"
      ? "border-l-[var(--issm-brand)]"
      : tone === "success"
        ? "border-l-[var(--issm-green)]"
        : tone === "warning"
          ? "border-l-[var(--issm-amber)]"
          : tone === "danger"
            ? "border-l-[var(--issm-danger)]"
            : "border-l-[var(--issm-navy)]";

  const iconTone =
    tone === "success"
      ? "text-[var(--issm-green)]"
      : tone === "warning"
        ? "text-[var(--issm-amber)]"
        : tone === "brand"
          ? "text-[var(--issm-brand)]"
          : tone === "danger"
            ? "text-[var(--issm-danger)]"
            : "text-[var(--issm-navy)]";

  const displayValue = value === null || value === undefined ? "—" : value;
  const share =
    shareOf && shareOf > 0 && typeof value === "number" ? pct(value, shareOf) : null;

  const body = (
    <div
      className={cn(
        "flex h-full min-h-[5.25rem] flex-col rounded-2xl border border-[var(--issm-line)] border-l-4 bg-[var(--issm-surface)] px-3 py-3 shadow-[var(--issm-shadow-soft)]",
        toneBorder,
        href &&
          "transition hover:-translate-y-0.5 hover:border-[var(--issm-navy)]/30 hover:shadow-[0_8px_20px_rgba(15,23,42,0.06)]",
        className,
      )}
    >
      {icon || chevron ? (
        <div className="mb-2 flex items-start justify-between gap-2">
          {icon ? (
            <span
              className={cn(
                "inline-flex h-8 w-8 items-center justify-center rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-bg)]",
                iconTone,
              )}
              aria-hidden
            >
              {icon}
            </span>
          ) : (
            <span />
          )}
          {chevron ? (
            <ChevronRight
              className="h-4 w-4 shrink-0 text-[var(--issm-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--issm-brand)]"
              aria-hidden
            />
          ) : null}
        </div>
      ) : null}
      <p className="m-0 text-[length:var(--issm-adm-label)] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-1 text-[length:var(--issm-adm-kpi)] font-bold tabular-nums leading-none text-[var(--issm-ink)]">
        {displayValue}
      </p>
      <p
        className={cn(
          "m-0 mt-auto pt-1 text-[length:var(--issm-adm-micro)]",
          hint ? "text-[var(--issm-muted)]" : "invisible",
        )}
      >
        {hint || "—"}
      </p>
      {context ? (
        <p className="m-0 mt-1 text-[length:var(--issm-adm-micro)] font-medium text-[var(--issm-ink)]">
          {context}
        </p>
      ) : null}
      {share !== null ? (
        <div className="mt-2 flex items-center gap-2">
          <ProgressBar
            value={share}
            tone={tone === "success" ? "success" : tone === "warning" ? "warning" : "navy"}
            size="lg"
            className="flex-1"
          />
          <span className="text-[11px] tabular-nums text-[var(--issm-muted)]">{share}%</span>
        </div>
      ) : null}
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        prefetch={false}
        aria-label={`${label}: ${displayValue}`}
        data-testid={dataTestId}
        className="group block h-full no-underline"
      >
        {body}
      </Link>
    );
  }
  return body;
}

export function AdmissionsMetricCard({
  title,
  children,
  action,
  className,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4 shadow-[var(--issm-shadow-soft)]",
        className,
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-[length:var(--issm-adm-section)] font-bold text-[var(--issm-ink)]">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}
