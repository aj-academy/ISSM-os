import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Canonical Admissions page header.
 * Default size strengthens hierarchy (~20px) vs card/section titles (~14px).
 * Use `size="compact"` for dense operational sub-views on 1366×768.
 */
export function AdmissionsPageHeader({
  title,
  description,
  actions,
  meta,
  status,
  breadcrumb,
  leading,
  size = "default",
  className,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  meta?: ReactNode;
  /** Optional status badge row (e.g. AdmissionsStatusBadge). */
  status?: ReactNode;
  /** Optional back / breadcrumb context above the title. */
  breadcrumb?: ReactNode;
  /** Inline leading control (e.g. Back) beside the title. */
  leading?: ReactNode;
  size?: "default" | "compact";
  className?: string;
}) {
  if (!title && !description && !actions && !meta && !status && !breadcrumb && !leading) {
    return null;
  }

  const titleClass =
    size === "compact"
      ? "m-0 text-[length:var(--issm-adm-title-compact)] font-bold tracking-tight text-[var(--issm-ink)]"
      : "m-0 text-[length:var(--issm-adm-title)] font-bold tracking-tight text-[var(--issm-ink)] sm:text-[22px]";

  return (
    <div
      className={cn(
        "mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--issm-line)] pb-3",
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        {breadcrumb ? (
          <div className="text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
            {breadcrumb}
          </div>
        ) : null}
        <div className="flex min-w-0 items-start gap-2.5">
          {leading}
          <div className="min-w-0 space-y-1">
            {title ? <h1 className={titleClass}>{title}</h1> : null}
            {description ? (
              <p className="m-0 max-w-3xl break-words text-[length:var(--issm-adm-meta)] text-[var(--issm-muted)] sm:text-[13px]">
                {description}
              </p>
            ) : null}
          </div>
        </div>
        {status ? <div className="flex flex-wrap items-center gap-2 pt-1">{status}</div> : null}
        {meta ? (
          <div className="pt-1 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
            {meta}
          </div>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>
      ) : null}
    </div>
  );
}
