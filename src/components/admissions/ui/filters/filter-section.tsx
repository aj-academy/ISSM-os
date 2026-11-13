import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AdmissionsFilterSection({
  title,
  description,
  children,
  className,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-2 border-b border-[var(--issm-line)] pb-3 last:border-b-0 last:pb-0", className)}>
      {title ? (
        <div className="min-w-0">
          <h3 className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
            {title}
          </h3>
          {description ? (
            <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">{description}</p>
          ) : null}
        </div>
      ) : null}
      <div className="space-y-3">{children}</div>
    </section>
  );
}
