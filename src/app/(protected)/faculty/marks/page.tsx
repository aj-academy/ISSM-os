import { MarksListView } from "@/components/academic-marks/marks-list-view";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function FacultyMarksPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const data = await loadMarksListPage(session, "FACULTY");

  return (
    <DashboardShell
      title="Marks"
      roleLabel="Faculty"
      userName={session.user.full_name}
      sidebarCurrent="marks"
    >
      <MarksListView {...data} />
    </DashboardShell>
  );
}
