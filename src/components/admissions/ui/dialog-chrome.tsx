import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Dialog chrome helpers for Admissions confirmations.
 * Visual foundation only — compose with existing native dialog / future Radix dialog.
 */
export function AdmissionsDialogHeader({
  title,
  description,
  className,
}: {
  title: string;
  description?: string;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1", className)}>
      <h2 className="m-0 text-[length:var(--issm-adm-section)] font-bold text-[var(--issm-ink)]">
        {title}
      </h2>
      {description ? (
        <p className="m-0 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
          {description}
        </p>
      ) : null}
    </div>
  );
}

export function AdmissionsDialogActions({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mt-4 flex flex-wrap items-center justify-end gap-2", className)}>
      {children}
    </div>
  );
}
