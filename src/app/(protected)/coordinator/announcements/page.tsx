import { AnnouncementsWorkspace } from "@/components/academic-announcements/announcements-workspace";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAnnouncementsListPage } from "@/server/services/academic-announcements/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAnnouncementsPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadAnnouncementsListPage(session, "FACULTY_COORDINATOR");

  return (
    <DashboardShell
      title="Announcements"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="announcements"
    >
      <AnnouncementsWorkspace {...data} />
    </DashboardShell>
  );
}
