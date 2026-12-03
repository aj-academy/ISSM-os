import Link from "next/link";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AcademicAssessmentCenterWorkspace } from "@/components/academic-assessments/academic-assessment-center-workspace";
import { AcademicAssessmentForm } from "@/components/academic-assessments/academic-assessment-form";
import { AcademicQuestionBuilder } from "@/components/academic-assessments/academic-question-builder";
import { AssessmentActions } from "@/components/academic-assessments/assessment-actions";
import { AssessmentDetails } from "@/components/academic-assessments/assessment-details";
import {
  AssessmentAccessNotice,
  AssessmentErrorState,
  AssessmentNotFoundState,
} from "@/components/academic-assessments/assessment-states";
import { Button } from "@/components/ui/button";
import type { AcademicAssessmentQuestion } from "@/lib/academic/assessment-questions";
import type { AssessmentCalendarMode, AssessmentOpsView } from "@/lib/academic/assessment-calendar";
import { assessmentReportsPath } from "@/lib/academic/assessment-reports";
import {
  findFacultyAssignmentForScope,
  type FacultyAssessmentAssignment,
} from "@/lib/academic/assessment-faculty";
import type { AssessmentScopeOptions } from "@/lib/academic/assessment-form";
import { academicAssessmentActionAllowedForRole } from "@/lib/academic/assessment-lifecycle";
import type {
  AssessmentActionHandlers,
  AssessmentDetailResult,
  AssessmentFormSubmitHandler,
  AssessmentListResult,
  FacultyAssessmentActionHandlers,
} from "@/lib/academic/assessment-service-contract";
import {
  assessmentActionHref,
  assessmentBuildHref,
  assessmentListHref,
  canCreateAssessment,
  type AssessmentDialogAction,
  type AssessmentListFilters,
  type AssessmentWorkspaceRole,
} from "@/lib/academic/assessment-ui";

const LIST_INTRO: Record<AssessmentWorkspaceRole, string> = {
  ACADEMIC_ADMIN: "Plan and track assessments for every class in your institution.",
  FACULTY_COORDINATOR: "Plan and track assessments for the classes in your academic scope.",
  FACULTY: "Plan and track assessments for the subjects and sections assigned to you.",
};

function NotConfigured() {
  return <p className="text-muted-foreground">Database is not configured.</p>;
}

function RetryLink({ href }: { href: string }) {
  return (
    <Button asChild size="compact" variant="outline">
      <Link href={href}>Try again</Link>
    </Button>
  );
}

export function AssessmentListView({
  role,
  basePath,
  configured,
  loadError,
  filters,
  filterError,
  list,
  scopeOptions,
  timeZone,
  canCreate = canCreateAssessment(role),
  facultyAssignments,
  accessNotice = null,
  ops: opsProp = "all",
  layout: _layoutProp = "list",
  nowIso = new Date().toISOString(),
  monthParam: _monthParam,
}: {
  role: AssessmentWorkspaceRole;
  basePath: string;
  configured: boolean;
  loadError: string | null;
  filters: AssessmentListFilters;
  filterError: string | null;
  list: AssessmentListResult;
  scopeOptions: AssessmentScopeOptions;
  timeZone: string | null;
  /** Narrower than the role matrix, e.g. Faculty without a current assignment. */
  canCreate?: boolean;
  facultyAssignments?: readonly FacultyAssessmentAssignment[];
  /** Replaces the workspace when the caller has no usable access (e.g. no faculty profile). */
  accessNotice?: string | null;
  ops?: AssessmentOpsView | string;
  layout?: AssessmentCalendarMode | string;
  nowIso?: string;
  monthParam?: string;
}) {
  const currentHref = assessmentListHref(basePath, filters);
  const createHref = `${basePath}/new`;
  const marksHref =
    role === "ACADEMIC_ADMIN"
      ? "/academics/admin/marks"
      : role === "FACULTY_COORDINATOR"
        ? "/academics/coordinator/marks"
        : "/academics/faculty/marks";

  return (
    <div className="space-y-4" data-assessment-center="academic">
      <header className="space-y-2 border-b border-[var(--issm-line)] pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-[20px] font-semibold tracking-tight text-[var(--issm-ink)]">
              Assessment Center
            </h1>
            <p className="max-w-2xl text-[13px] text-[var(--issm-muted)]">{LIST_INTRO[role]}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!accessNotice ? (
              <>
                <Button asChild size="compact" variant="outline">
                  <Link href={marksHref} data-nav="assessment-marks">
                    Marks
                  </Link>
                </Button>
                <Button asChild size="compact" variant="outline">
                  <Link href={assessmentReportsPath(role)} data-nav="assessment-reports">
                    Results
                  </Link>
                </Button>
              </>
            ) : null}
            {canCreate && !accessNotice ? (
              <Button asChild size="compact">
                <Link href={createHref} data-nav="assessment-create">
                  Create Assessment
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </header>
      {!configured ? <NotConfigured /> : null}
      {loadError ? (
        <AssessmentErrorState message={loadError} action={<RetryLink href={currentHref} />} />
      ) : accessNotice ? (
        <AssessmentAccessNotice message={accessNotice} />
      ) : (
        <AcademicAssessmentCenterWorkspace
          role={role}
          basePath={basePath}
          filters={filters}
          filterError={filterError}
          list={list}
          scopeOptions={scopeOptions}
          timeZone={timeZone}
          canCreate={canCreate}
          facultyAssignments={facultyAssignments}
          ops={opsProp}
          nowIso={nowIso}
        />
      )}
    </div>
  );
}

export function AssessmentCreateView({
  basePath,
  configured,
  loadError,
  scopeOptions,
  timeZone,
  facultyAssignments,
  accessNotice = null,
  onSubmit,
}: {
  basePath: string;
  configured: boolean;
  loadError: string | null;
  scopeOptions?: AssessmentScopeOptions;
  timeZone: string | null;
  /** Faculty: scope is chosen from these assignments instead of master options. */
  facultyAssignments?: readonly FacultyAssessmentAssignment[];
  accessNotice?: string | null;
  /** Persistence wiring; omitted keeps submit disabled. */
  onSubmit?: AssessmentFormSubmitHandler;
}) {
  return (
    <div className="space-y-3" data-assessment-center-create="true">
      <AcademicBackLink href={basePath} label="Back to Assessments" />
      <p className="text-[13px] text-[var(--issm-muted)]">
        New assessments start as drafts. Saving a draft opens the question builder. Save &amp;
        Schedule makes the assessment visible to students in the selected section.
      </p>
      {!configured ? <NotConfigured /> : null}
      {loadError ? (
        <AssessmentErrorState
          title="Academic options could not be loaded."
          message={loadError}
          action={<RetryLink href={`${basePath}/new`} />}
        />
      ) : accessNotice ? (
        <AssessmentAccessNotice title="You cannot create assessments yet." message={accessNotice} />
      ) : (
        <AcademicAssessmentForm
          mode="create"
          basePath={basePath}
          cancelHref={basePath}
          scopeOptions={scopeOptions}
          facultyAssignments={facultyAssignments}
          timeZone={timeZone}
          onSubmit={onSubmit}
        />
      )}
    </div>
  );
}

export function AssessmentDetailView({
  role,
  basePath,
  id,
  configured,
  loadError,
  detail,
  timeZone,
  editRequested,
  buildStep = false,
  initialDialog,
  facultyAssignments,
  accessNotice = null,
  questions = [],
  onSubmit,
  handlers,
}: {
  role: AssessmentWorkspaceRole;
  basePath: string;
  id: string;
  configured: boolean;
  loadError: string | null;
  detail: AssessmentDetailResult;
  timeZone: string | null;
  editRequested: boolean;
  /** When true with mode=edit, focus the native question builder. */
  buildStep?: boolean;
  initialDialog: AssessmentDialogAction | null;
  /** Faculty: edits and lifecycle date checks run against the matching assignment. */
  facultyAssignments?: readonly FacultyAssessmentAssignment[];
  accessNotice?: string | null;
  questions?: AcademicAssessmentQuestion[];
  onSubmit?: AssessmentFormSubmitHandler;
  handlers?: AssessmentActionHandlers | FacultyAssessmentActionHandlers;
}) {
  const assessment = detail.assessment;
  const editingSchedule = editRequested && assessment?.status === "DRAFT" && !buildStep;
  const showBuilder = assessment?.status === "DRAFT";
  const canManageQuestions =
    showBuilder === true && academicAssessmentActionAllowedForRole("UPDATE_DRAFT", role);
  const facultyAssignment =
    facultyAssignments && assessment ? findFacultyAssignmentForScope(facultyAssignments, assessment) : null;
  return (
    <div className="space-y-3" data-assessment-detail="true">
      <AcademicBackLink href={basePath} label="Back to Assessments" />
      {!configured ? <NotConfigured /> : null}
      {loadError ? (
        <AssessmentErrorState
          title="This assessment could not be loaded."
          message={loadError}
          action={<RetryLink href={assessmentActionHref(basePath, id, "VIEW")} />}
        />
      ) : accessNotice ? (
        <AssessmentAccessNotice message={accessNotice} />
      ) : !assessment ? (
        <AssessmentNotFoundState backHref={basePath} />
      ) : editingSchedule ? (
        <>
          <AcademicAssessmentForm
            mode="edit"
            basePath={basePath}
            cancelHref={assessmentActionHref(basePath, assessment.id, "VIEW")}
            assessment={assessment}
            facultyAssignments={facultyAssignments}
            timeZone={timeZone}
            onSubmit={onSubmit}
          />
          {showBuilder ? (
            <p className="text-[13px] text-[var(--issm-muted)]">
              After schedule details,{" "}
              <Link
                href={assessmentBuildHref(basePath, assessment.id)}
                className="font-medium text-[var(--issm-ink)] underline"
              >
                open the question builder
              </Link>
              .
            </p>
          ) : null}
        </>
      ) : (
        <>
          {!buildStep ? (
            <>
              <AssessmentActions
                assessment={assessment}
                role={role}
                basePath={basePath}
                timeZone={timeZone}
                initialDialog={initialDialog}
                facultyAssignment={facultyAssignment}
                handlers={handlers}
              />
              <AssessmentDetails assessment={assessment} timeZone={timeZone} />
            </>
          ) : (
            <p className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2 text-[13px]">
              Build questions for this draft: upload Excel/CSV, attach a PDF paper, add a Google Form, or use the
              native builder. Save the question bank before scheduling.
            </p>
          )}
          {showBuilder ? (
            <AcademicQuestionBuilder
              assessmentId={assessment.id}
              assessmentTitle={assessment.title}
              basePath={basePath}
              canManage={canManageQuestions}
              initialQuestions={questions}
              building={buildStep}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
