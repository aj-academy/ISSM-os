import { IssmSpinner } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

/**
 * Soft in-shell route transition — centered spinner only (no progress bar).
 * Sidebar stays mounted; avoids a blank full-viewport takeover.
 */
export function AdmissionsRoutePending({
  label = "Loading…",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[min(24rem,55dvh)] flex-col items-center justify-center gap-3 px-4 py-10",
        className,
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="admissions-route-pending"
    >
      <IssmSpinner size="page" />
      <span className="text-[length:var(--issm-adm-micro)] font-medium text-[var(--issm-muted)]">
        {label}
      </span>
    </div>
  );
}
