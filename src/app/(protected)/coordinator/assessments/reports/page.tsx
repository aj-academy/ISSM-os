import { AssessmentReportsWorkspace } from "@/components/academic-assessments/assessment-reports-workspace";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentReportsPage } from "@/server/services/academic-assessments/reports-workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAssessmentReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadAssessmentReportsPage(session, "FACULTY_COORDINATOR", await searchParams);

  return (
    <DashboardShell
      title="Assessment Reports"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="assessments"
    >
      <AssessmentReportsWorkspace role="FACULTY_COORDINATOR" {...data} />
    </DashboardShell>
  );
}
