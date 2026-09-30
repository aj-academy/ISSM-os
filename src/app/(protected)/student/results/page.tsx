import { StudentResultsListView } from "@/components/academic-marks/student-results-views";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentResultsListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function StudentResultsPage() {
  const session = await guardRoleRoute(["STUDENT"]);
  const data = await loadStudentResultsListPage(session);

  return (
    <DashboardShell
      title="Results"
      roleLabel="Student"
      userName={session.user.full_name}
      sidebarCurrent="results"
    >
      <StudentResultsListView {...data} />
    </DashboardShell>
  );
}
