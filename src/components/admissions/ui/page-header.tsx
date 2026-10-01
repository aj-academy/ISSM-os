import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AdmissionsPageHeader({
  title,
  description,
  actions,
  meta,
  className,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  meta?: ReactNode;
  className?: string;
}) {
  if (!title && !description && !actions && !meta) return null;
  return (
    <div
      className={cn(
        "mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--issm-line)] pb-3",
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        {title ? (
          <h2 className="m-0 text-[15px] font-bold tracking-tight text-[var(--issm-ink)]">{title}</h2>
        ) : null}
        {description ? <p className="m-0 text-xs text-[var(--issm-muted)]">{description}</p> : null}
        {meta ? <div className="pt-1 text-xs text-[var(--issm-muted)]">{meta}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
