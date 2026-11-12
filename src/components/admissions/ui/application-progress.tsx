"use client";

import { useRouter, usePathname } from "next/navigation";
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
  description,
  className,
  compact = false,
  interactive = false,
  orientation = "horizontal",
  onAfterSelect,
}: {
  stages: LifecycleStage[];
  title?: string;
  description?: string;
  className?: string;
  compact?: boolean;
  /** When true, clicking a stage updates ?tab= on the current route. */
  interactive?: boolean;
  orientation?: "horizontal" | "vertical";
  onAfterSelect?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();

  function onStageSelect(tabId: string) {
    if (!interactive) return;
    // Preserve unrelated query params (e.g. desk, filters) when switching stage tabs.
    const params =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search)
        : new URLSearchParams();
    params.set("tab", tabId);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    onAfterSelect?.();
  }

  const stepper = (
    <AdmissionsLifecycleStepper
      stages={stages}
      orientation={orientation}
      onStageSelect={interactive ? onStageSelect : undefined}
    />
  );

  if (compact) {
    return (
      <div className={cn("rounded-lg border border-[var(--issm-line)] bg-white p-3", className)}>
        <p className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
          {title}
        </p>
        {stepper}
      </div>
    );
  }

  return (
    <AdmissionsSectionCard title={title} description={description} className={className}>
      {stepper}
    </AdmissionsSectionCard>
  );
}
