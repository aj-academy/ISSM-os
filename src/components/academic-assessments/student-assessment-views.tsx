import Link from "next/link";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AssessmentDetails } from "@/components/academic-assessments/assessment-details";
import { AssessmentFilters } from "@/components/academic-assessments/assessment-filters";
import {
  AssessmentAccessNotice,
  AssessmentEmptyState,
  AssessmentErrorState,
  AssessmentNotFoundState,
} from "@/components/academic-assessments/assessment-states";
import { AssessmentStatusBadge } from "@/components/academic-assessments/assessment-status-badge";
import { AssessmentMetricCards } from "@/components/academic-assessments/assessment-summary-cards";
import { StudentAssessmentViewAction } from "@/components/academic-assessments/student-assessment-view-action";
import { Button } from "@/components/ui/button";
import {
  EMPTY_ASSESSMENT_SCOPE_OPTIONS,
  type AssessmentScopeOptions,
} from "@/lib/academic/assessment-form";
import {
  formatStudentAssessmentDate,
  formatStudentAssessmentTime,
  hasActiveStudentAssessmentFilters,
  STUDENT_ASSESSMENT_VIEW_LABELS,
  STUDENT_ASSESSMENT_VIEWS,
  STUDENT_ASSESSMENTS_PATH,
  studentAssessmentDayLabel,
  studentAssessmentListHref,
  studentEnrolmentLabel,
  type StudentAssessmentDetail,
  type StudentAssessmentFilters,
  type StudentAssessmentListItem,
  type StudentAssessmentSummary,
  type StudentAssessmentView,
  type StudentEnrolmentContext,
} from "@/lib/academic/assessment-student";
import { assessmentRelativeDayLabel } from "@/lib/academic/assessment-upcoming";
import {
  assessmentTypeLabel,
  EMPTY_ASSESSMENT_FILTERS,
  formatAssessmentMaximumMarks,
  type AssessmentListFilters,
} from "@/lib/academic/assessment-ui";

const EMPTY_VIEW_MESSAGE: Record<StudentAssessmentView, string> = {
  upcoming: "No upcoming assessments.",
  completed: "No completed assessments yet.",
  cancelled: "No cancelled assessments.",
  all: "No assessments are available for your current academic enrolment.",
};

const NO_ASSESSMENTS_MESSAGE = "No assessments are available for your current academic enrolment.";

function NotConfigured() {
  return <p className="text-muted-foreground">Database is not configured.</p>;
}

function detailHref(id: string) {
  return `${STUDENT_ASSESSMENTS_PATH}/${encodeURIComponent(id)}`;
}

function ViewLink({ item }: { item: Pick<StudentAssessmentListItem, "id" | "title"> }) {
  return <StudentAssessmentViewAction item={item} timeZone={null} />;
}

function ViewTabs({
  filters,
  summary,
}: {
  filters: StudentAssessmentFilters;
  summary: StudentAssessmentSummary;
}) {
  const counts: Partial<Record<StudentAssessmentView, number>> = {
    upcoming: summary.upcoming,
    completed: summary.completed,
    cancelled: summary.cancelled,
  };
  return (
    <nav aria-label="Assessment views">
      <ul className="flex flex-wrap gap-1 border-b border-[var(--issm-line)]">
        {STUDENT_ASSESSMENT_VIEWS.map((view) => {
          const current = filters.view === view;
          const count = counts[view];
          return (
            <li key={view}>
              <Link
                href={studentAssessmentListHref(filters, { view })}
                aria-current={current ? "page" : undefined}
                data-view={view}
                className={`inline-flex items-center gap-1 border-b-2 px-3 py-2 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  current
                    ? "border-[var(--issm-ink)] text-[var(--issm-ink)]"
                    : "border-transparent text-[var(--issm-muted)] hover:text-[var(--issm-ink)]"
                }`}
              >
                {STUDENT_ASSESSMENT_VIEW_LABELS[view]}
                {count !== undefined ? <span className="font-normal">({count})</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function UpcomingCards({
  items,
  nowIso,
  timeZone,
}: {
  items: StudentAssessmentListItem[];
  nowIso: string;
  timeZone: string | null;
}) {
  return (
    <ul className="grid gap-2 md:grid-cols-2" aria-label="Upcoming assessments">
      {items.map((item) => {
        const day =
          studentAssessmentDayLabel(item.startsAt, nowIso, timeZone) ??
          assessmentRelativeDayLabel(item, nowIso, timeZone) ??
          "Upcoming";
        return (
          <li
            key={item.id}
            data-assessment-status={item.status}
            className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <p className="text-[12px] font-semibold text-[var(--issm-muted)]" data-day-label={day}>
                  {day}
                </p>
                <h3 className="text-[14px] font-semibold text-[var(--issm-ink)]">
                  <Link href={detailHref(item.id)} className="hover:underline">
                    {item.title}
                  </Link>
                </h3>
                <p className="text-[12px] text-[var(--issm-muted)]">
                  {item.subjectLabel} · {assessmentTypeLabel(item.assessmentType)}
                </p>
              </div>
              <AssessmentStatusBadge status={item.status} />
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-[var(--issm-muted)]">Date</dt>
              <dd>{formatStudentAssessmentDate(item.startsAt, timeZone)}</dd>
              <dt className="text-[var(--issm-muted)]">Start time</dt>
              <dd>{formatStudentAssessmentTime(item.startsAt, timeZone)}</dd>
              {item.endsAt ? (
                <>
                  <dt className="text-[var(--issm-muted)]">End</dt>
                  <dd>
                    {formatStudentAssessmentDate(item.endsAt, timeZone)},{" "}
                    {formatStudentAssessmentTime(item.endsAt, timeZone)}
                  </dd>
                </>
              ) : null}
              <dt className="text-[var(--issm-muted)]">Maximum Marks</dt>
              <dd>{formatAssessmentMaximumMarks(item.maximumMarks)}</dd>
            </dl>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] text-[var(--issm-muted)]" data-instructions={item.hasInstructions}>
                {item.hasInstructions ? "Instructions available" : "No instructions"}
              </p>
              <ViewLink item={item} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Read-only list: below lg only Assessment, Subject, Date, Status and View remain. */
function StudentAssessmentTable({
  items,
  timeZone,
}: {
  items: StudentAssessmentListItem[];
  timeZone: string | null;
}) {
  return (
    <>
      <div className="academic-table-wrap issm-table-scroll scrollbar-hidden hidden md:block">
        <table className="academic-table min-w-[600px]" data-table-layout="student">
          <caption className="sr-only">My assessments</caption>
          <thead>
            <tr>
              <th scope="col">Assessment</th>
              <th scope="col" className="hidden lg:table-cell">
                Type
              </th>
              <th scope="col">Subject</th>
              <th scope="col">Date</th>
              <th scope="col" className="hidden lg:table-cell">
                Time
              </th>
              <th scope="col" className="hidden lg:table-cell">
                Maximum Marks
              </th>
              <th scope="col">Status</th>
              <th scope="col" className="academic-col-actions">
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} data-assessment-status={item.status}>
                <td className="max-w-[240px]">
                  <Link
                    href={detailHref(item.id)}
                    className="font-semibold text-[var(--issm-ink)] hover:underline"
                  >
                    {item.title}
                  </Link>
                  <p className="text-[12px] text-[var(--issm-muted)] lg:hidden">
                    {assessmentTypeLabel(item.assessmentType)} ·{" "}
                    {formatStudentAssessmentTime(item.startsAt, timeZone)} · Maximum Marks{" "}
                    {formatAssessmentMaximumMarks(item.maximumMarks)}
                  </p>
                </td>
                <td className="hidden whitespace-nowrap lg:table-cell">
                  {assessmentTypeLabel(item.assessmentType)}
                </td>
                <td>{item.subjectLabel}</td>
                <td className="whitespace-nowrap">{formatStudentAssessmentDate(item.startsAt, timeZone)}</td>
                <td className="hidden whitespace-nowrap lg:table-cell">
                  {formatStudentAssessmentTime(item.startsAt, timeZone)}
                </td>
                <td className="hidden lg:table-cell">{formatAssessmentMaximumMarks(item.maximumMarks)}</td>
                <td>
                  <AssessmentStatusBadge status={item.status} />
                </td>
                <td className="academic-col-actions">
                  <ViewLink item={item} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-2 md:hidden" aria-label="Assessments">
        {items.map((item) => (
          <li
            key={item.id}
            data-assessment-status={item.status}
            className="space-y-2 rounded-md border border-[var(--issm-line)] bg-white p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <Link
                href={detailHref(item.id)}
                className="min-w-0 text-[14px] font-semibold text-[var(--issm-ink)] hover:underline"
              >
                {item.title}
              </Link>
              <AssessmentStatusBadge status={item.status} />
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-[var(--issm-muted)]">Type</dt>
              <dd>{assessmentTypeLabel(item.assessmentType)}</dd>
              <dt className="text-[var(--issm-muted)]">Subject</dt>
              <dd>{item.subjectLabel}</dd>
              <dt className="text-[var(--issm-muted)]">Date</dt>
              <dd>{formatStudentAssessmentDate(item.startsAt, timeZone)}</dd>
              <dt className="text-[var(--issm-muted)]">Time</dt>
              <dd>{formatStudentAssessmentTime(item.startsAt, timeZone)}</dd>
              <dt className="text-[var(--issm-muted)]">Maximum Marks</dt>
              <dd>{formatAssessmentMaximumMarks(item.maximumMarks)}</dd>
            </dl>
            <div className="flex justify-end">
              <ViewLink item={item} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function toSharedFilters(filters: StudentAssessmentFilters): AssessmentListFilters {
  return {
    ...EMPTY_ASSESSMENT_FILTERS,
    search: filters.search,
    assessmentType: filters.assessmentType,
    subjectId: filters.subjectId,
    fromDate: filters.fromDate,
    toDate: filters.toDate,
  };
}

function subjectOptions(
  subjects: Array<{ id: string; label: string }>,
  enrolment: StudentEnrolmentContext,
): AssessmentScopeOptions {
  return {
    ...EMPTY_ASSESSMENT_SCOPE_OPTIONS,
    subjects: subjects.map((subject) => ({
      ...subject,
      programmeId: enrolment.programmeId,
      semesterId: enrolment.semesterId,
    })),
  };
}

const STUDENT_FILTER_FIELDS = ["subjectId"] as const;

export function StudentAssessmentListView({
  configured,
  loadError,
  accessNotice,
  enrolment,
  filters,
  filterError,
  total,
  summary,
  items,
  subjects,
  nowIso,
  timeZone,
}: {
  configured: boolean;
  loadError: string | null;
  accessNotice: string | null;
  enrolment: StudentEnrolmentContext | null;
  filters: StudentAssessmentFilters;
  filterError: string | null;
  total: number;
  summary: StudentAssessmentSummary;
  items: StudentAssessmentListItem[];
  subjects: Array<{ id: string; label: string }>;
  nowIso: string;
  timeZone: string | null;
}) {
  const currentHref = studentAssessmentListHref(filters);
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-[var(--issm-muted)]">
        {enrolment
          ? `Assessments for your current enrolment: ${studentEnrolmentLabel(enrolment)}.`
          : "Assessments for your current academic enrolment."}
      </p>
      {!configured ? <NotConfigured /> : null}
      {loadError ? (
        <AssessmentErrorState
          message={loadError}
          action={
            <Button asChild size="compact" variant="outline">
              <Link href={currentHref}>Try again</Link>
            </Button>
          }
        />
      ) : accessNotice ? (
        <AssessmentAccessNotice message={accessNotice} />
      ) : !enrolment ? null : total === 0 ? (
        <AssessmentEmptyState message={NO_ASSESSMENTS_MESSAGE} />
      ) : (
        <>
          <AssessmentMetricCards
            cards={[
              { label: "Upcoming Assessments", value: summary.upcoming },
              { label: "Completed Assessments", value: summary.completed },
              { label: "Cancelled", value: summary.cancelled },
            ]}
          />
          <ViewTabs filters={filters} summary={summary} />
          <AssessmentFilters
            key={currentHref}
            basePath={STUDENT_ASSESSMENTS_PATH}
            filters={toSharedFilters(filters)}
            options={subjectOptions(subjects, enrolment)}
            scopeFields={STUDENT_FILTER_FIELDS}
            showStatus={false}
            preservedParams={filters.view === "upcoming" ? {} : { view: filters.view }}
          />
          {filterError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {filterError}
            </p>
          ) : null}
          <section aria-labelledby="student-assessments-heading" className="space-y-2">
            <h2 id="student-assessments-heading" className="text-[14px] font-semibold text-[var(--issm-ink)]">
              {filters.view === "all"
                ? "All assessments"
                : `${STUDENT_ASSESSMENT_VIEW_LABELS[filters.view]} assessments`}
            </h2>
            {items.length === 0 ? (
              <AssessmentEmptyState
                message={EMPTY_VIEW_MESSAGE[filters.view]}
                filtered={hasActiveStudentAssessmentFilters(filters)}
              />
            ) : filters.view === "upcoming" ? (
              <UpcomingCards items={items} nowIso={nowIso} timeZone={timeZone} />
            ) : (
              <StudentAssessmentTable items={items} timeZone={timeZone} />
            )}
          </section>
        </>
      )}
    </div>
  );
}

export function StudentAssessmentDetailView({
  id,
  configured,
  loadError,
  accessNotice,
  assessment,
  timeZone,
  googleFormUrl = null,
}: {
  id: string;
  configured: boolean;
  loadError: string | null;
  accessNotice: string | null;
  assessment: StudentAssessmentDetail | null;
  timeZone: string | null;
  googleFormUrl?: string | null;
}) {
  return (
    <div className="space-y-3">
      <AcademicBackLink href={STUDENT_ASSESSMENTS_PATH} label="Back to My Assessments" />
      {!configured ? <NotConfigured /> : null}
      {loadError ? (
        <AssessmentErrorState
          title="This assessment could not be loaded."
          message={loadError}
          action={
            <Button asChild size="compact" variant="outline">
              <Link href={detailHref(id)}>Try again</Link>
            </Button>
          }
        />
      ) : accessNotice ? (
        <AssessmentAccessNotice message={accessNotice} />
      ) : !assessment ? (
        configured ? <AssessmentNotFoundState backHref={STUDENT_ASSESSMENTS_PATH} /> : null
      ) : (
        <>
          <AssessmentDetails audience="student" assessment={assessment} timeZone={timeZone} />
          {googleFormUrl ? (
            <p className="text-[13px]">
              <a href={googleFormUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline">
                Open Google Form
              </a>
              <span className="text-[var(--issm-muted)]">
                {" "}
                — opening this link does not submit or score the assessment in ISSM.
              </span>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
