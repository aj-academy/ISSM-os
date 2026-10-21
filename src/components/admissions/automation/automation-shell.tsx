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

/** Shared control chrome for Automation forms — ISSM tokens, not raw Tailwind border gray. */
export const automationControlClassName =
  "rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2 text-sm text-[var(--issm-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--issm-brand)]";

export function AutomationStatusGlossary() {
  return (
    <p className="m-0 text-[11px] leading-relaxed text-[var(--issm-muted)]">
      <span className="font-semibold text-[var(--issm-ink)]">Status meaning:</span> PENDING =
      queued · PROCESSING = sending · SENT = email service accepted · FAILED = send failed ·
      DELIVERED only when delivery evidence exists.
    </p>
  );
}
