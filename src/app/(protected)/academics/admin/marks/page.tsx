import { MarksListView } from "@/components/academic-marks/marks-list-view";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function AdminMarksPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const data = await loadMarksListPage(session, "ACADEMIC_ADMIN");

  return (
    <DashboardShell
      title="Marks"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="marks"
    >
      <MarksListView {...data} />
    </DashboardShell>
  );
}
