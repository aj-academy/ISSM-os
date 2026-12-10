"use client";

import { cn } from "@/lib/utils";

/**
 * Thin fixed brand progress strip for soft Academics operations
 * (search, pagination, save, import polling). Indeterminate only —
 * never invents a percentage. Unmounts when `active` is false.
 */
export function AcademicsOperationProgress({
  active,
  label = "Working…",
  className,
}: {
  active: boolean;
  label?: string;
  className?: string;
}) {
  if (!active) return null;

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0 z-[80] flex flex-col",
        className,
      )}
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      data-testid="academics-operation-progress"
    >
      <div
        className="issm-adm-progress-track h-[3px] w-full max-w-none rounded-none"
        data-size="sm"
        data-tone="brand"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="issm-adm-progress-indeterminate"
          data-tone="brand"
        />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}
