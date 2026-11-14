import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Lead / student summary surface — dense CRM identity block.
 * Prefer truncate for table rows; wrap for detail panels.
 */
export function AdmissionsSummaryCard({
  title,
  subtitle,
  meta,
  status,
  actions,
  href,
  nameMode = "truncate",
  className,
}: {
  title: string;
  subtitle?: string;
  meta?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  href?: string;
  nameMode?: "truncate" | "wrap";
  className?: string;
}) {
  const nameClass = nameMode === "wrap" ? "issm-adm-wrap-name" : "issm-adm-truncate-name";
  const body = (
    <article
      className={cn(
        "rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-[var(--issm-adm-space-3)] shadow-[var(--issm-shadow-soft)] sm:p-[var(--issm-adm-space-4)]",
        href && "transition-colors hover:border-[var(--issm-brand)]/35",
        className,
      )}
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3
            className={cn(
              "m-0 text-[length:var(--issm-adm-section)] font-bold text-[var(--issm-ink)]",
              nameClass,
            )}
            title={title}
          >
            {title}
          </h3>
          {subtitle ? (
            <p
              className={cn(
                "m-0 text-[length:var(--issm-adm-meta)] text-[var(--issm-muted)]",
                nameClass,
              )}
              title={subtitle}
            >
              {subtitle}
            </p>
          ) : null}
          {meta ? (
            <div className="pt-1 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
              {meta}
            </div>
          ) : null}
          {status ? <div className="flex flex-wrap gap-2 pt-2">{status}</div> : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap justify-end gap-2">{actions}</div> : null}
      </div>
    </article>
  );

  if (href) {
    return (
      <Link href={href} prefetch={false} className="block min-w-0 no-underline">
        {body}
      </Link>
    );
  }
  return body;
}
