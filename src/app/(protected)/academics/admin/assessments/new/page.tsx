import { AssessmentCreateView } from "@/components/academic-assessments/assessment-views";
import { ADMIN_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { submitAcademicAssessmentFormAction } from "@/server/actions/academic-assessments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentCreatePage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function AdminCreateAssessmentPage() {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const data = await loadAssessmentCreatePage(session, "ACADEMIC_ADMIN");

  return (
      <AssessmentCreateView
        basePath={ADMIN_ASSESSMENTS_PATH}
        onSubmit={submitAcademicAssessmentFormAction}
        {...data}
      />
  );
}
