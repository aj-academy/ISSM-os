import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PlacementStaffSurface({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[20px] border border-[#E5E7EB] bg-white px-5 py-5 shadow-[0_8px_24px_rgba(16,42,67,0.04)]",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function PlacementPageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        <h2 className="text-lg font-semibold tracking-tight text-[#102A43]">{title}</h2>
        {description ? (
          <p className="text-sm text-[var(--issm-muted)]">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

export function PlacementToolbar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-[14px] border border-[#E5E7EB] bg-[#F6F8FB] p-3 sm:flex-row sm:flex-wrap sm:items-center",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PlacementEmptyState({
  title,
  description,
  actionHint,
  icon: Icon,
  action,
  className,
}: {
  title: string;
  description?: string;
  actionHint?: string;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-3 rounded-[16px] border border-dashed border-[#E5E7EB] bg-[#F6F8FB] px-5 py-8",
        className,
      )}
      role="status"
    >
      {Icon ? (
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#173B67] shadow-[0_1px_2px_rgba(16,42,67,0.06)]">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
      ) : null}
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[#102A43]">{title}</p>
        {description ? (
          <p className="mt-1 max-w-md text-sm text-[var(--issm-muted)]">{description}</p>
        ) : null}
        {actionHint ? (
          <p className="mt-2 text-xs font-medium text-[var(--issm-brand-dark)]">{actionHint}</p>
        ) : null}
      </div>
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}

export function PlacementFeedback({
  ok,
  message,
}: {
  ok: boolean;
  message: string;
}) {
  return (
    <p
      className={cn(
        "whitespace-pre-line text-sm",
        ok ? "text-[var(--issm-navy)]" : "text-[var(--issm-danger)]",
      )}
      role={ok ? "status" : "alert"}
    >
      {message}
    </p>
  );
}

export function PlacementSummaryStats({
  items,
}: {
  items: Array<{
    label: string;
    value: string | number;
    icon?: LucideIcon;
    hint?: string;
  }>;
}) {
  return (
    <div
      className={cn(
        "grid gap-3",
        items.length <= 2
          ? "sm:grid-cols-2"
          : items.length === 3
            ? "sm:grid-cols-3"
            : "sm:grid-cols-2 lg:grid-cols-4",
      )}
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div
            key={item.label}
            className="flex h-full min-h-[4.75rem] items-center gap-3 rounded-[14px] border border-[#E5E7EB] bg-[#F6F8FB] px-3.5 py-3"
          >
            {Icon ? (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#173B67] shadow-[0_1px_2px_rgba(16,42,67,0.05)]">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
            ) : null}
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--issm-muted)]">{item.label}</p>
              <p className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight text-[#102A43]">
                {item.value}
              </p>
              {item.hint ? (
                <p className="mt-0.5 text-[11px] text-[var(--issm-muted)]">{item.hint}</p>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PlacementSectionHeading({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-semibold text-[var(--issm-navy)]">{title}</h3>
      {description ? <p className="text-sm text-[var(--issm-muted)]">{description}</p> : null}
    </div>
  );
}
