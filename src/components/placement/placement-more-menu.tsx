"use client";

import type { ReactNode } from "react";
import { EllipsisVertical } from "lucide-react";
import { cn } from "@/lib/utils";

/** One menu icon for secondary Placement row actions. */
export function PlacementMoreMenu({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={cn("relative", className)}>
      <summary
        className={cn(
          "inline-flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-md",
          "border border-input text-[var(--issm-navy)]",
          "hover:bg-[var(--issm-bg)]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--issm-brand)]",
          "[&::-webkit-details-marker]:hidden",
        )}
        aria-label={label}
        title="More actions"
      >
        <EllipsisVertical className="h-4 w-4" aria-hidden />
      </summary>
      <div
        className={cn(
          "absolute right-0 z-30 mt-1 flex min-w-[11rem] flex-col gap-1 rounded-md",
          "border border-[var(--issm-line)] bg-white p-1 shadow-[0_12px_40px_rgba(16,20,28,0.12)]",
        )}
      >
        {children}
      </div>
    </details>
  );
}
