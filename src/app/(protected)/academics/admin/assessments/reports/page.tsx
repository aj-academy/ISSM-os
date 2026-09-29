import { AssessmentReportsWorkspace } from "@/components/academic-assessments/assessment-reports-workspace";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentReportsPage } from "@/server/services/academic-assessments/reports-workspace";

export const dynamic = "force-dynamic";

export default async function AdminAssessmentReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const data = await loadAssessmentReportsPage(session, "ACADEMIC_ADMIN", await searchParams);

  return (
    <DashboardShell
      title="Assessment Reports"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="assessments"
    >
      <AssessmentReportsWorkspace role="ACADEMIC_ADMIN" {...data} />
    </DashboardShell>
  );
}
