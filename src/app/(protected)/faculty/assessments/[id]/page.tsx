import { AssessmentDetailView } from "@/components/academic-assessments/assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { facultyAccessNotice, facultyAssignmentsOf } from "@/lib/academic/assessment-faculty";
import { facultyAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import {
  FACULTY_ASSESSMENTS_PATH,
  parseAssessmentDialogAction,
} from "@/lib/academic/assessment-ui";
import {
  facultyAssessmentActionHandlers,
} from "@/server/actions/academic-assessment-handlers";
import { submitFacultyAssessmentFormAction } from "@/server/actions/academic-assessments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadFacultyAssessmentDetailPage } from "@/server/services/academic-assessments/faculty-workspace";

export const dynamic = "force-dynamic";

export default async function FacultyAssessmentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const { id } = await params;
  const query = await searchParams;
  const { access, ...data } = await loadFacultyAssessmentDetailPage(session, id);

  return (
    <AcademicsDeskPageChrome
      title="Assessment"
      backFallbackHref={academicsPath("/academics/faculty")}
      subnavItems={facultyAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentDetailView
        role="FACULTY"
        basePath={FACULTY_ASSESSMENTS_PATH}
        id={id}
        editRequested={query.mode === "edit"}
        buildStep={query.step === "build"}
        initialDialog={parseAssessmentDialogAction(query.action)}
        facultyAssignments={facultyAssignmentsOf(access)}
        accessNotice={facultyAccessNotice(access)}
        onSubmit={submitFacultyAssessmentFormAction}
        handlers={facultyAssessmentActionHandlers}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
