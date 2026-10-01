import { cn } from "@/lib/utils";

export function PlacementEmptyState({
  title,
  description,
  actionHint,
  className,
}: {
  title: string;
  description?: string;
  actionHint?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-md border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] px-4 py-6 text-sm",
        className,
      )}
      role="status"
    >
      <p className="font-medium text-[var(--issm-navy)]">{title}</p>
      {description ? <p className="mt-1 text-[var(--issm-muted)]">{description}</p> : null}
      {actionHint ? (
        <p className="mt-2 text-xs font-medium text-[var(--issm-brand-dark)]">{actionHint}</p>
      ) : null}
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
        "text-sm",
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
  items: Array<{ label: string; value: string | number }>;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.label}
          className="flex h-full min-h-[4.5rem] flex-col justify-between rounded-md border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2"
        >
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--issm-muted)]">
            {item.label}
          </p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-[var(--issm-navy)]">{item.value}</p>
        </div>
      ))}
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
