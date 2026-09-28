import { AssessmentListView } from "@/components/academic-assessments/assessment-views";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { ADMIN_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentListPage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function AdminAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const data = await loadAssessmentListPage(session, "ACADEMIC_ADMIN", await searchParams);

  return (
    <DashboardShell
      title="Assessments"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="assessments"
    >
      <AssessmentListView role="ACADEMIC_ADMIN" basePath={ADMIN_ASSESSMENTS_PATH} {...data} />
    </DashboardShell>
  );
}
