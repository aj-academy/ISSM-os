import { Suspense } from "react";
import { AcademicSchedulingShell } from "@/components/academic-scheduling/academic-scheduling-shell";
import { ClassContextStep } from "@/components/academic-scheduling/class-context-step";
import { ReviewStep } from "@/components/academic-scheduling/review-step";
import { SchedulingStepActions } from "@/components/academic-scheduling/step-actions";
import { TeachingAssignmentsWorkspace } from "@/components/academic-mapping/teaching-assignments-workspace";
import { DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { TimetableManagerWorkspace } from "@/components/timetable/manager-workspace";
import type { LoadedSchedulingWorkspace } from "@/server/services/academic-scheduling/load-workspace";

export function AcademicSchedulingPageView({
  basePath,
  data,
}: {
  basePath: "/academics/admin/scheduling" | "/academics/coordinator/scheduling";
  data: LoadedSchedulingWorkspace;
}) {
  const {
    configured,
    step,
    context,
    labels,
    options,
    canManageClassTeacher,
    mappingQuery,
    assignmentItems,
    assignmentTotal,
    campusFaculty,
    timetableItems,
    assignments,
    masters,
    week,
    weekStart,
    loadError,
  } = data;

  const mappingBasePath =
    basePath === "/academics/admin/scheduling"
      ? "/academics/admin/scheduling"
      : "/academics/coordinator/scheduling";

  return (
    <AcademicSchedulingShell
      basePath={basePath}
      step={step}
      context={context}
      contextLabels={labels}
    >
      {!configured ? <DashboardUnconfigured /> : null}
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      {configured && step === "class" ? (
        <ClassContextStep
          basePath={basePath}
          initial={context}
          options={{
            programmes: options.programmes,
            academicYears: options.academicYears,
            batches: options.batches,
            semesters: options.semesters,
            sections: options.sections,
          }}
        />
      ) : null}

      {configured && step === "allocate" ? (
        <div className="space-y-3">
          <TeachingAssignmentsWorkspace
            basePath={mappingBasePath}
            query={mappingQuery}
            items={assignmentItems}
            total={assignmentTotal}
            loadError={loadError}
            configured={configured}
            canManageClassTeacher={canManageClassTeacher}
            options={options}
            campusFaculty={campusFaculty}
            embedded
          />
          <SchedulingStepActions
            basePath={basePath}
            context={context}
            backStep="class"
            nextStep="timetable"
            nextLabel="Continue to timetable"
          />
        </div>
      ) : null}

      {configured && step === "timetable" ? (
        <div className="space-y-3">
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading timetable…</p>}>
            <TimetableManagerWorkspace
              key={`${context.programmeId}:${context.academicYearId}:${context.sectionId}:${weekStart}`}
              basePath={basePath}
              items={timetableItems}
              assignments={assignments.filter(
                (row) => !context.sectionId || row.sectionId === context.sectionId,
              )}
              week={week}
              weekStart={weekStart}
              initialProgrammeId={context.programmeId}
              initialAcademicYearId={context.academicYearId}
              initialSectionId={context.sectionId}
              initialView="week"
              loadError={loadError}
              programmes={masters?.programmes}
              semesters={masters?.semesters}
              sections={masters?.sections}
              academicYears={masters?.academicYears}
              specializations={masters?.specializations}
              description="Schedule periods for the selected class using active subject-faculty assignments. Publish from the controls below when ready."
            />
          </Suspense>
          <SchedulingStepActions
            basePath={basePath}
            context={context}
            backStep="allocate"
            nextStep="review"
            nextLabel="Review summary"
          />
        </div>
      ) : null}

      {configured && step === "review" ? (
        <ReviewStep
          basePath={basePath}
          context={context}
          labels={labels}
          assignments={assignmentItems}
          timetableEntryCount={timetableItems.length}
          publishedCount={timetableItems.filter((row) => row.status === "PUBLISHED").length}
          draftCount={timetableItems.filter((row) => row.status === "DRAFT").length}
        />
      ) : null}
    </AcademicSchedulingShell>
  );
}
