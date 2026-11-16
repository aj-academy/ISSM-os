import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AdmissionsStatCard({
  label,
  value,
  href,
  hint,
  tone = "default",
  className,
}: {
  label: string;
  value: number | string;
  href?: string;
  hint?: string;
  tone?: "default" | "brand" | "success" | "warning" | "danger";
  className?: string;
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

  const body = (
    <div
      className={cn(
        "flex h-full min-h-[5.25rem] flex-col rounded-lg border border-[var(--issm-line)] border-l-4 bg-[var(--issm-surface)] px-3 py-3 shadow-[var(--issm-shadow-soft)]",
        toneBorder,
        href && "transition hover:border-[var(--issm-brand)]/40",
        className,
      )}
    >
      <p className="m-0 text-[length:var(--issm-adm-label)] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {label}
      </p>
      <p className="m-0 mt-1 text-[length:var(--issm-adm-kpi)] font-bold tabular-nums leading-none text-[var(--issm-ink)]">
        {value}
      </p>
      <p
        className={cn(
          "m-0 mt-auto pt-1 text-[length:var(--issm-adm-micro)]",
          hint ? "text-[var(--issm-muted)]" : "invisible",
        )}
      >
        {hint || "—"}
      </p>
    </div>
  );

  if (href) {
    return (
      <Link href={href} prefetch={false} className="block h-full no-underline">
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
        "rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4 shadow-[var(--issm-shadow-soft)]",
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
