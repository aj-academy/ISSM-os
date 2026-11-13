import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type LeadSourceJourneyStep = {
  key: "first" | "latest" | "closing";
  label: string;
  value: string | null;
  hint?: string | null;
};

/**
 * Visual First → Latest → Closing attribution strip.
 * Values come from buildSourceIntelligenceView — dimensions stay independent.
 */
export function LeadSourceJourney({
  steps,
  className,
}: {
  steps: LeadSourceJourneyStep[];
  className?: string;
}) {
  return (
    <ol
      className={cn(
        "m-0 grid list-none gap-2 p-0 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:items-stretch",
        className,
      )}
      aria-label="Source attribution journey"
    >
      {steps.map((step, index) => (
        <li key={step.key} className="contents">
          <div className="rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-3 py-2.5">
            <p className="m-0 text-[10px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
              {step.label}
            </p>
            <p
              className={cn(
                "m-0 mt-1 text-[13px] font-semibold",
                step.value ? "text-[var(--issm-ink)]" : "text-[var(--issm-muted)]",
              )}
              title={step.value ?? undefined}
            >
              {step.value ?? "Not yet defined"}
            </p>
            {step.hint ? (
              <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">{step.hint}</p>
            ) : null}
          </div>
          {index < steps.length - 1 ? (
            <div
              className="hidden items-center justify-center text-[var(--issm-muted)] sm:flex"
              aria-hidden
            >
              <ChevronRight className="h-4 w-4" />
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
