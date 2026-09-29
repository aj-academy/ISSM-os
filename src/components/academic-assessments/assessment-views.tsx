import Link from "next/link";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import { AcademicAssessmentForm } from "@/components/academic-assessments/academic-assessment-form";
import { AssessmentActions } from "@/components/academic-assessments/assessment-actions";
import { AssessmentDetails } from "@/components/academic-assessments/assessment-details";
import { AssessmentFilters } from "@/components/academic-assessments/assessment-filters";
import {
  AssessmentAccessNotice,
  AssessmentEmptyState,
  AssessmentErrorState,
  AssessmentNotFoundState,
} from "@/components/academic-assessments/assessment-states";
import { AssessmentSummaryCards } from "@/components/academic-assessments/assessment-summary-cards";
import { AcademicAssessmentTable } from "@/components/academic-assessments/assessment-table";
import { Button } from "@/components/ui/button";
import {
  findFacultyAssignmentForScope,
  type FacultyAssessmentAssignment,
} from "@/lib/academic/assessment-faculty";
import type { AssessmentScopeOptions } from "@/lib/academic/assessment-form";
import type {
  AssessmentDetailResult,
  AssessmentListResult,
} from "@/lib/academic/assessment-service-contract";
import {
  assessmentActionHref,
  assessmentListHref,
  canCreateAssessment,
  hasActiveAssessmentFilters,
  type AssessmentDialogAction,
  type AssessmentListFilters,
  type AssessmentWorkspaceRole,
} from "@/lib/academic/assessment-ui";

const LIST_INTRO: Record<AssessmentWorkspaceRole, string> = {
  ACADEMIC_ADMIN: "Plan and track assessments for every class in your institution.",
  FACULTY_COORDINATOR: "Plan and track assessments for the classes in your academic scope.",
  FACULTY: "Plan and track assessments for the subjects and sections assigned to you.",
};

const FACULTY_FILTER_FIELDS = ["subjectId", "sectionId"] as const;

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
  accessNotice = null,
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
  /** Replaces the workspace when the caller has no usable access (e.g. no faculty profile). */
  accessNotice?: string | null;
}) {
  const currentHref = assessmentListHref(basePath, filters);
  const createHref = `${basePath}/new`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-[var(--issm-muted)]">{LIST_INTRO[role]}</p>
        {canCreate && !accessNotice ? (
          <Button asChild size="compact">
            <Link href={createHref}>Create Assessment</Link>
          </Button>
        ) : null}
      </div>
      {!configured ? <NotConfigured /> : null}
      {loadError ? (
        <AssessmentErrorState message={loadError} action={<RetryLink href={currentHref} />} />
      ) : accessNotice ? (
        <AssessmentAccessNotice message={accessNotice} />
      ) : (
        <>
          <AssessmentSummaryCards summary={list.summary} role={role} />
          <AssessmentFilters
            key={currentHref}
            basePath={basePath}
            filters={filters}
            options={scopeOptions}
            scopeFields={role === "FACULTY" ? FACULTY_FILTER_FIELDS : undefined}
          />
          {filterError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {filterError}
            </p>
          ) : null}
          {list.items.length === 0 ? (
            <AssessmentEmptyState
              role={role}
              createHref={createHref}
              filtered={hasActiveAssessmentFilters(filters)}
              canCreate={canCreate}
            />
          ) : (
            <div className="space-y-2">
              <AcademicAssessmentTable
                items={list.items}
                basePath={basePath}
                role={role}
                timeZone={timeZone}
              />
              <AcademicPagination
                total={list.total}
                page={list.page}
                pageCount={list.pageCount}
                previousHref={assessmentListHref(basePath, filters, { page: Math.max(1, list.page - 1) })}
                nextHref={assessmentListHref(basePath, filters, {
                  page: Math.min(list.pageCount, list.page + 1),
                })}
              />
            </div>
          )}
        </>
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
}: {
  basePath: string;
  configured: boolean;
  loadError: string | null;
  scopeOptions?: AssessmentScopeOptions;
  timeZone: string | null;
  /** Faculty: scope is chosen from these assignments instead of master options. */
  facultyAssignments?: readonly FacultyAssessmentAssignment[];
  accessNotice?: string | null;
}) {
  return (
    <div className="space-y-3">
      <AcademicBackLink href={basePath} label="Back to Assessments" />
      <p className="text-[13px] text-[var(--issm-muted)]">
        New assessments start as drafts. Save &amp; Schedule makes the assessment visible to students
        in the selected section.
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
  initialDialog,
  facultyAssignments,
  accessNotice = null,
}: {
  role: AssessmentWorkspaceRole;
  basePath: string;
  id: string;
  configured: boolean;
  loadError: string | null;
  detail: AssessmentDetailResult;
  timeZone: string | null;
  editRequested: boolean;
  initialDialog: AssessmentDialogAction | null;
  /** Faculty: edits and lifecycle date checks run against the matching assignment. */
  facultyAssignments?: readonly FacultyAssessmentAssignment[];
  accessNotice?: string | null;
}) {
  const assessment = detail.assessment;
  const editing = editRequested && assessment?.status === "DRAFT";
  const facultyAssignment =
    facultyAssignments && assessment ? findFacultyAssignmentForScope(facultyAssignments, assessment) : null;
  return (
    <div className="space-y-3">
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
      ) : editing ? (
        <AcademicAssessmentForm
          mode="edit"
          basePath={basePath}
          cancelHref={assessmentActionHref(basePath, assessment.id, "VIEW")}
          assessment={assessment}
          facultyAssignments={facultyAssignments}
          timeZone={timeZone}
        />
      ) : (
        <>
          <AssessmentActions
            assessment={assessment}
            role={role}
            basePath={basePath}
            timeZone={timeZone}
            initialDialog={initialDialog}
            facultyAssignment={facultyAssignment}
          />
          <AssessmentDetails assessment={assessment} timeZone={timeZone} />
        </>
      )}
    </div>
  );
}
