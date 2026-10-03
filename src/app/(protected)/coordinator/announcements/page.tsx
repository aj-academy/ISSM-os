import { AnnouncementsWorkspace } from "@/components/academic-announcements/announcements-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAnnouncementsListPage } from "@/server/services/academic-announcements/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAnnouncementsPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadAnnouncementsListPage(session, "FACULTY_COORDINATOR");

  return (
    <>

      <AnnouncementsWorkspace {...data} />
    
    </>
  );
}
