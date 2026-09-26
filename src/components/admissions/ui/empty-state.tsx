import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AdmissionsEmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] px-4 py-8 text-center",
        className,
      )}
      role="status"
    >
      <p className="m-0 text-sm font-semibold text-[var(--issm-ink)]">{title}</p>
      {description ? (
        <p className="mx-auto mt-1 max-w-md text-xs text-[var(--issm-muted)]">{description}</p>
      ) : null}
      {action ? <div className="mt-3 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function AdmissionsErrorState({
  title = "Unable to load",
  description,
  className,
}: {
  title?: string;
  description: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-[var(--issm-danger)]/30 bg-[var(--issm-danger)]/5 px-4 py-3 text-sm text-[var(--issm-danger)]",
        className,
      )}
      role="alert"
    >
      <p className="m-0 font-semibold">{title}</p>
      <p className="m-0 mt-1 text-xs">{description}</p>
    </div>
  );
}

export function AdmissionsLoadingState({
  label = "Loading…",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("rounded-lg border border-[var(--issm-line)] bg-white px-4 py-6 text-center", className)}
      role="status"
      aria-live="polite"
    >
      <p className="m-0 text-sm text-[var(--issm-muted)]">{label}</p>
    </div>
  );
}
