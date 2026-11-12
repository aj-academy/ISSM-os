import Link from "next/link";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { DataTablePagination } from "@/components/data-table";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { AcademicAssessmentForm } from "@/components/academic-assessments/academic-assessment-form";
import { AcademicQuestionBuilder } from "@/components/academic-assessments/academic-question-builder";
import {
  AssessmentCalendarPanel,
  AssessmentOpsTabs,
} from "@/components/academic-assessments/assessment-calendar";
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
import type { AcademicAssessmentQuestion } from "@/lib/academic/assessment-questions";
import {
  assessmentMonthAnchor,
  filterAssessmentsByOpsView,
  parseAssessmentCalendarMode,
  parseAssessmentOpsView,
  summarizeAssessmentOps,
  type AssessmentCalendarMode,
  type AssessmentOpsView,
} from "@/lib/academic/assessment-calendar";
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

function filtersAsQuery(filters: AssessmentListFilters): Record<string, string> {
  const href = assessmentListHref("/_", filters);
  const qs = href.includes("?") ? href.slice(href.indexOf("?") + 1) : "";
  const params = new URLSearchParams(qs);
  const out: Record<string, string> = {};
  params.forEach((value, key) => {
    out[key] = value;
  });
  return out;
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
  ops: opsProp = "all",
  layout: layoutProp = "list",
  nowIso = new Date().toISOString(),
  monthParam,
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
  ops?: AssessmentOpsView | string;
  layout?: AssessmentCalendarMode | string;
  nowIso?: string;
  monthParam?: string;
}) {
  const ops = parseAssessmentOpsView(opsProp);
  const layout = parseAssessmentCalendarMode(layoutProp);
  const currentHref = assessmentListHref(basePath, filters);
  const createHref = `${basePath}/new`;
  const opsCounts = summarizeAssessmentOps(list.items, nowIso, timeZone);
  const filteredItems =
    ops === "all" && layout === "list"
      ? list.items
      : filterAssessmentsByOpsView(list.items, ops, nowIso, timeZone);
  const monthAnchor = assessmentMonthAnchor(nowIso, timeZone, monthParam);
  const showCalendarSurface = layout === "month" || ops !== "all";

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
            <p className="text-[12px] text-[var(--issm-muted)]">
              Create a draft, build the native question bank, then schedule. Drafts stay private until
              scheduled; published results appear for students only after marks are released.
            </p>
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
        <div
          className="flex flex-wrap gap-2"
          role="tablist"
          aria-label="Assessment category"
        >
          <span className="rounded-md bg-primary px-2.5 py-1 text-[13px] font-medium text-primary-foreground">
            Academic
          </span>
          <Link
            href="/placements/dashboard"
            className="rounded-md px-2.5 py-1 text-[13px] text-secondary-foreground hover:bg-secondary"
          >
            Placement
          </Link>
        </div>
      </header>
      {!configured ? <NotConfigured /> : null}
      {loadError ? (
        <AssessmentErrorState message={loadError} action={<RetryLink href={currentHref} />} />
      ) : accessNotice ? (
        <AssessmentAccessNotice message={accessNotice} />
      ) : (
        <>
          <section aria-labelledby="assessment-overview-heading" className="space-y-2">
            <h2 id="assessment-overview-heading" className="text-[13px] font-semibold text-[var(--issm-ink)]">
              Overview
            </h2>
            <AssessmentSummaryCards summary={list.summary} role={role} />
          </section>
          <section aria-labelledby="assessment-library-heading" className="space-y-2">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="assessment-library-heading" className="text-[13px] font-semibold text-[var(--issm-ink)]">
                  Assessment library
                </h2>
                <p className="text-[12px] text-[var(--issm-muted)]">
                  Draft, scheduled, and completed assessments for your academic scope.
                </p>
              </div>
            </div>
            <AssessmentOpsTabs
              basePath={basePath}
              role={role}
              ops={ops}
              layout={layout}
              counts={{
                today: opsCounts.today,
                week: opsCounts.week,
                upcoming: opsCounts.upcoming,
                pending: opsCounts.pending,
                completed: opsCounts.completed,
                cancelled: opsCounts.cancelled,
              }}
              filtersQuery={filtersAsQuery(filters)}
            />
            <AssessmentFilters
              key={currentHref}
              basePath={basePath}
              filters={filters}
              options={scopeOptions}
              scopeFields={role === "FACULTY" ? FACULTY_FILTER_FIELDS : undefined}
              preservedParams={{
                ...(ops !== "all" ? { ops } : {}),
                ...(layout !== "list" ? { layout } : {}),
              }}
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
            ) : showCalendarSurface ? (
              <AssessmentCalendarPanel
                items={filteredItems}
                basePath={basePath}
                role={role}
                ops={ops}
                layout={layout}
                nowIso={nowIso}
                timeZone={timeZone}
                monthAnchor={monthAnchor}
              />
            ) : (
              <div className="space-y-2">
                <AcademicAssessmentTable
                  items={list.items}
                  basePath={basePath}
                  role={role}
                  timeZone={timeZone}
                />
                <DataTablePagination
                  page={list.page}
                  totalPages={list.pageCount}
                  total={list.total}
                  pageSize={DEFAULT_PAGE_SIZE}
                  previousHref={assessmentListHref(basePath, filters, {
                    page: Math.max(1, list.page - 1),
                  })}
                  nextHref={assessmentListHref(basePath, filters, {
                    page: list.page + 1,
                  })}
                />
              </div>
            )}
          </section>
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
              Build the native question bank for this draft, save, then return to schedule details when
              ready.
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
