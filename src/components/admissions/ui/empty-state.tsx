import type { ReactNode } from "react";
import { IssmLoader } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

export function AdmissionsEmptyState({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  /** Optional lightweight visual — keep subtle; do not dominate. */
  icon?: ReactNode;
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
      {icon ? (
        <div className="mb-2 flex justify-center text-[var(--issm-muted)]" aria-hidden>
          {icon}
        </div>
      ) : null}
      <p className="m-0 text-[length:var(--issm-adm-body)] font-semibold text-[var(--issm-ink)]">
        {title}
      </p>
      {description ? (
        <p className="mx-auto mt-1 max-w-md text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-3 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

/**
 * Consistent error surface — distinct from empty/warning.
 * Prefer human copy; never pass stack traces or raw provider payloads.
 */
export function AdmissionsErrorState({
  title = "Unable to load",
  description,
  action,
  retryLabel = "Retry",
  onRetry,
  signInHref,
  signInLabel = "Sign in again",
  className,
}: {
  title?: string;
  description?: string | null;
  /** Custom action cluster (overrides onRetry button when provided alone is fine). */
  action?: ReactNode;
  retryLabel?: string;
  onRetry?: () => void;
  /** When set, shows Sign in instead of (or beside) Retry for session-end failures. */
  signInHref?: string | null;
  signInLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-[var(--issm-danger)]/30 bg-[var(--issm-danger)]/5 px-4 py-3 text-[length:var(--issm-adm-body)] text-[var(--issm-danger)]",
        className,
      )}
      role="alert"
    >
      <p className="m-0 font-semibold">{title}</p>
      {description && description !== title ? (
        <p className="m-0 mt-1 text-[length:var(--issm-adm-micro)] text-[var(--issm-danger)]/90">
          {description}
        </p>
      ) : null}
      {action || onRetry || signInHref ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {action}
          {signInHref ? (
            <a
              href={signInHref}
              className="issm-adm-focus-ring inline-flex h-8 items-center rounded-md border border-[var(--issm-danger)]/35 bg-white px-2.5 text-[12px] font-semibold text-[var(--issm-danger)] hover:bg-[var(--issm-danger)]/5"
            >
              {signInLabel}
            </a>
          ) : onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="issm-adm-focus-ring inline-flex h-8 items-center rounded-md border border-[var(--issm-danger)]/35 bg-white px-2.5 text-[12px] font-semibold text-[var(--issm-danger)] hover:bg-[var(--issm-danger)]/5"
            >
              {retryLabel}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Common Admissions loading fallback — shared IssmLoader ring / brand double-arc spinner (no card chrome).
 * Use across desks, route loading.tsx, Suspense fallbacks, and drawer shells.
 */
export function AdmissionsLoadingState({
  label = "Loading…",
  className,
  fullScreen = false,
}: {
  label?: string;
  className?: string;
  /** Center in the visible main pane (page-to-page navigation). */
  fullScreen?: boolean;
}) {
  return (
    <IssmLoader
      variant="section"
      label={label}
      className={cn(
        fullScreen
          ? "min-h-[calc(100dvh-9.5rem)] py-16 sm:min-h-[calc(100dvh-8rem)]"
          : undefined,
        className,
      )}
    />
  );
}
