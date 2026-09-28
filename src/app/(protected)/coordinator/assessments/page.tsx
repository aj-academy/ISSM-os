import { AssessmentListView } from "@/components/academic-assessments/assessment-views";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { COORDINATOR_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentListPage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadAssessmentListPage(session, "FACULTY_COORDINATOR", await searchParams);

  return (
    <DashboardShell
      title="Assessments"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="assessments"
    >
      <AssessmentListView
        role="FACULTY_COORDINATOR"
        basePath={COORDINATOR_ASSESSMENTS_PATH}
        {...data}
      />
    </DashboardShell>
  );
}
