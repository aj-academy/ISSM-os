import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AdmissionsSectionCard({
  title,
  description,
  actions,
  children,
  className,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-lg border border-[var(--issm-line)] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]",
        className,
      )}
    >
      {title || description || actions ? (
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--issm-line)] px-4 py-3">
          <div className="min-w-0">
            {title ? <h3 className="m-0 text-sm font-bold text-[var(--issm-ink)]">{title}</h3> : null}
            {description ? (
              <p className="m-0 mt-0.5 text-xs text-[var(--issm-muted)]">{description}</p>
            ) : null}
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

export function AdmissionsFilterBar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-end gap-2 rounded-lg border border-[var(--issm-line)] bg-white p-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function AdmissionsDataTable({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("issm-table-wrap overflow-x-auto rounded-lg border border-[var(--issm-line)] bg-white", className)}>
      <table className="w-full min-w-[720px] border-collapse text-left text-[12px]">{children}</table>
    </div>
  );
}
