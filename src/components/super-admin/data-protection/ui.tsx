import type { ReactNode } from "react";
import { MetricCard } from "@/components/dashboard/metric-card";
import { cn } from "@/lib/utils";

/** Shared control styling for Data Protection screens (Trash + future requests). */
export const dataProtectionFieldClass =
  "h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm text-[var(--issm-ink)] shadow-none outline-none focus-visible:border-[var(--issm-navy)] focus-visible:ring-2 focus-visible:ring-[var(--issm-navy)]/15";

export function DataProtectionEmptyState({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-[12px] border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] px-5 py-10 text-center",
        className,
      )}
      role="status"
    >
      {icon ? (
        <div className="mb-3 flex justify-center text-[var(--issm-muted)]" aria-hidden>
          {icon}
        </div>
      ) : null}
      <p className="m-0 text-base font-semibold text-[var(--issm-ink)]">{title}</p>
      {description ? (
        <p className="mx-auto mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function DataProtectionSummaryStrip({
  items,
  ariaLabel = "Summary",
}: {
  items: Array<{ label: string; value: number; hint?: string }>;
  ariaLabel?: string;
}) {
  return (
    <section aria-label={ariaLabel}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {items.map((item) => (
          <MetricCard
            key={item.label}
            compact
            label={item.label}
            value={item.value}
            hint={item.hint}
          />
        ))}
      </div>
    </section>
  );
}

export function DataProtectionToolbar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-[12px] border border-[var(--issm-line)] bg-white p-3 sm:flex-row sm:flex-wrap sm:items-end",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function DataProtectionField({
  id,
  label,
  children,
  className,
}: {
  id: string;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label htmlFor={id} className={cn("block min-w-[10rem] flex-1 text-sm", className)}>
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
