import { AssessmentCreateView } from "@/components/academic-assessments/assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { facultyAccessNotice, facultyAssignmentsOf } from "@/lib/academic/assessment-faculty";
import { FACULTY_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { facultyAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { submitFacultyAssessmentFormAction } from "@/server/actions/academic-assessments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadFacultyAssessmentCreatePage } from "@/server/services/academic-assessments/faculty-workspace";

export const dynamic = "force-dynamic";

export default async function FacultyCreateAssessmentPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const { access, ...data } = await loadFacultyAssessmentCreatePage(session);

  return (
    <AcademicsDeskPageChrome
      title="Create Assessment"
      backFallbackHref={academicsPath("/academics/faculty")}
      subnavItems={facultyAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentCreateView
        basePath={FACULTY_ASSESSMENTS_PATH}
        facultyAssignments={facultyAssignmentsOf(access)}
        accessNotice={facultyAccessNotice(access)}
        onSubmit={submitFacultyAssessmentFormAction}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
