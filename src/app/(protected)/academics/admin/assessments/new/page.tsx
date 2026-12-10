import { AssessmentCreateView } from "@/components/academic-assessments/assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { ADMIN_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { adminAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { submitAcademicAssessmentFormAction } from "@/server/actions/academic-assessments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentCreatePage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function AdminCreateAssessmentPage() {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const data = await loadAssessmentCreatePage(session, "ACADEMIC_ADMIN");

  return (
    <AcademicsDeskPageChrome
      title="Create Assessment"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentCreateView
        basePath={ADMIN_ASSESSMENTS_PATH}
        onSubmit={submitAcademicAssessmentFormAction}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
