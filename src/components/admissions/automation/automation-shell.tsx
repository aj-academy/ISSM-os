import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Shared content width for Automation screens.
 * Caps stretch on ultra-wide viewports while keeping useful density on laptop.
 */
export function AutomationShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto w-full max-w-6xl space-y-5", className)}>{children}</div>
  );
}

export function AutomationStatusGlossary() {
  return (
    <p className="m-0 text-[11px] leading-relaxed text-[var(--issm-muted)]">
      <span className="font-semibold text-[var(--issm-ink)]">Status meaning:</span> PENDING =
      queued · PROCESSING = worker executing · SENT = provider accepted · FAILED = execution
      failed · DELIVERED only when delivery evidence exists.
    </p>
  );
}
