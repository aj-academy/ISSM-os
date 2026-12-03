import Link from "next/link";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AssessmentDetails } from "@/components/academic-assessments/assessment-details";
import {
  AssessmentAccessNotice,
  AssessmentEmptyState,
  AssessmentErrorState,
  AssessmentNotFoundState,
} from "@/components/academic-assessments/assessment-states";
import { StudentAssessmentCenterWorkspace } from "@/components/academic-assessments/student-assessment-center-workspace";
import { Button } from "@/components/ui/button";
import {
  STUDENT_ASSESSMENTS_PATH,
  studentAssessmentListHref,
  studentEnrolmentLabel,
  type StudentAssessmentDetail,
  type StudentAssessmentFilters,
  type StudentAssessmentListItem,
  type StudentAssessmentSummary,
  type StudentEnrolmentContext,
} from "@/lib/academic/assessment-student";

const NO_ASSESSMENTS_MESSAGE = "No assessments are available for your current academic enrolment.";

function NotConfigured() {
  return <p className="text-muted-foreground">Database is not configured.</p>;
}

function detailHref(id: string) {
  return `${STUDENT_ASSESSMENTS_PATH}/${encodeURIComponent(id)}`;
}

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
  allItems,
  subjects,
  nowIso: _nowIso,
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
  allItems?: StudentAssessmentListItem[];
  subjects: Array<{ id: string; label: string }>;
  nowIso: string;
  timeZone: string | null;
}) {
  const currentHref = studentAssessmentListHref(filters);
  const centerItems = allItems ?? items;
  return (
    <div className="space-y-4" data-assessment-center="student">
      <header className="space-y-1 border-b border-[var(--issm-line)] pb-3">
        <h1 className="text-[20px] font-semibold tracking-tight text-[var(--issm-ink)]">
          Assessment Center
        </h1>
        <p className="text-[13px] text-[var(--issm-muted)]">
          {enrolment
            ? `Assessments for your current enrolment: ${studentEnrolmentLabel(enrolment)}.`
            : "Assessments for your current academic enrolment."}
        </p>
      </header>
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
          {filterError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {filterError}
            </p>
          ) : null}
          <StudentAssessmentCenterWorkspace
            enrolment={enrolment}
            summary={summary}
            items={centerItems}
            subjects={subjects}
            timeZone={timeZone}
          />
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
              <a
                href={googleFormUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium underline"
              >
                Open Google Form
              </a>
              <span className="text-[var(--issm-muted)]">
                {" "}
                — opening this link does not submit the assessment in ISSM.
              </span>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
