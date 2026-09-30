import { MarksListView } from "@/components/academic-marks/marks-list-view";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorMarksPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadMarksListPage(session, "FACULTY_COORDINATOR");

  return (
    <DashboardShell
      title="Marks"
      roleLabel="Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="marks"
    >
      <MarksListView {...data} />
    </DashboardShell>
  );
}
