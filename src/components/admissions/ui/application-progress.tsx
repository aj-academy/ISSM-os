import {
  AdmissionsLifecycleStepper,
  type LifecycleStage,
} from "@/components/admissions/ui/lifecycle-stepper";
import { AdmissionsSectionCard } from "@/components/admissions/ui/section-card";
import { cn } from "@/lib/utils";

/**
 * Reusable application progress surface for Phase 5.
 * Backend-derived LifecycleStage[] remains the source of truth;
 * this component only clarifies hierarchy for operators.
 */
export function AdmissionsApplicationProgress({
  stages,
  title = "Admission journey",
  description = "Live stage progress from the canonical admissions workflow.",
  className,
  compact = false,
}: {
  stages: LifecycleStage[];
  title?: string;
  description?: string;
  className?: string;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <div className={cn("rounded-lg border border-[var(--issm-line)] bg-white p-3", className)}>
        <p className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          {title}
        </p>
        <AdmissionsLifecycleStepper stages={stages} />
      </div>
    );
  }

  return (
    <AdmissionsSectionCard title={title} description={description} className={className}>
      <AdmissionsLifecycleStepper stages={stages} />
    </AdmissionsSectionCard>
  );
}
