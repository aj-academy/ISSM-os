"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  schedulingHref,
  type AcademicSchedulingContext,
  type AcademicSchedulingStep,
} from "@/lib/academic-scheduling";

export function SchedulingStepActions({
  basePath,
  context,
  backStep,
  nextStep,
  nextLabel,
}: {
  basePath: string;
  context: AcademicSchedulingContext;
  backStep: AcademicSchedulingStep;
  nextStep?: AcademicSchedulingStep;
  nextLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--issm-line)] pt-3">
      <Button asChild size="compact" variant="outline">
        <Link href={schedulingHref(basePath, backStep, context)}>Back</Link>
      </Button>
      {nextStep ? (
        <Button asChild size="compact">
          <Link href={schedulingHref(basePath, nextStep, context)}>
            {nextLabel ?? "Continue"}
          </Link>
        </Button>
      ) : null}
    </div>
  );
}
