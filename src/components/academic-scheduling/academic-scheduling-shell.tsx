"use client";

import Link from "next/link";
import {
  ACADEMIC_SCHEDULING_STEP_META,
  ACADEMIC_SCHEDULING_STEPS,
  hasCompleteClassContext,
  schedulingHref,
  type AcademicSchedulingContext,
  type AcademicSchedulingStep,
} from "@/lib/academic-scheduling";
import { cn } from "@/lib/utils";

export function AcademicSchedulingShell({
  basePath,
  step,
  context,
  contextLabels,
  children,
}: {
  basePath: string;
  step: AcademicSchedulingStep;
  context: AcademicSchedulingContext;
  contextLabels?: {
    programme?: string;
    academicYear?: string;
    batch?: string;
    semester?: string;
    section?: string;
  };
  children: React.ReactNode;
}) {
  const complete = hasCompleteClassContext(context);
  const crumbs = [
    contextLabels?.programme,
    contextLabels?.academicYear,
    contextLabels?.batch,
    contextLabels?.semester,
    contextLabels?.section,
  ].filter(Boolean);

  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Academic Scheduling</h1>
        <p className="text-[13px] text-[var(--issm-muted)]">
          Select a class, allocate subject faculty, then schedule the timetable in one workspace.
        </p>
        {crumbs.length > 0 ? (
          <p className="mt-1 truncate text-[12px] font-medium text-[var(--issm-navy)]">
            {crumbs.join(" · ")}
          </p>
        ) : null}
      </div>

      <nav aria-label="Scheduling steps" className="flex flex-wrap gap-2">
        {ACADEMIC_SCHEDULING_STEPS.map((id) => {
          const meta = ACADEMIC_SCHEDULING_STEP_META[id];
          const locked = id !== "class" && !complete;
          const active = step === id;
          const href = locked
            ? schedulingHref(basePath, "class", context)
            : schedulingHref(basePath, id, context);
          return (
            <Link
              key={id}
              href={href}
              aria-current={active ? "step" : undefined}
              className={cn(
                "inline-flex h-8 items-center rounded-md border px-2.5 text-[12px] font-semibold",
                active
                  ? "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-brand)]"
                  : "border-[var(--issm-line)] bg-white text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]",
                locked && "opacity-60",
              )}
            >
              <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--issm-bg)] text-[10px]">
                {meta.index + 1}
              </span>
              {meta.short}
            </Link>
          );
        })}
      </nav>

      {children}
    </div>
  );
}
