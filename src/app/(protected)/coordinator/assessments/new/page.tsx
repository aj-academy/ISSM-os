import { AssessmentCreateView } from "@/components/academic-assessments/assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { COORDINATOR_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { coordinatorAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { submitAcademicAssessmentFormAction } from "@/server/actions/academic-assessments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentCreatePage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorCreateAssessmentPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadAssessmentCreatePage(session, "FACULTY_COORDINATOR");

  return (
    <AcademicsDeskPageChrome
      title="Create Assessment"
      backFallbackHref={academicsPath("/academics/coordinator")}
      subnavItems={coordinatorAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentCreateView
        basePath={COORDINATOR_ASSESSMENTS_PATH}
        onSubmit={submitAcademicAssessmentFormAction}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
