import { AssessmentCreateView } from "@/components/academic-assessments/assessment-views";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { COORDINATOR_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { submitAcademicAssessmentFormAction } from "@/server/actions/academic-assessments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentCreatePage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorCreateAssessmentPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadAssessmentCreatePage(session, "FACULTY_COORDINATOR");

  return (
    <DashboardShell
      title="Create Assessment"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="assessments"
    >
      <AssessmentCreateView
        basePath={COORDINATOR_ASSESSMENTS_PATH}
        onSubmit={submitAcademicAssessmentFormAction}
        {...data}
      />
    </DashboardShell>
  );
}
