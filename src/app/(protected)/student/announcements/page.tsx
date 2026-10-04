import { AnnouncementsWorkspace } from "@/components/academic-announcements/announcements-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAnnouncementsListPage } from "@/server/services/academic-announcements/workspace";

export const dynamic = "force-dynamic";

export default async function StudentAnnouncementsPage() {
  const session = await guardRoleRoute(["STUDENT"]);
  const data = await loadAnnouncementsListPage(session, "STUDENT");

  return (
    <>

      <AnnouncementsWorkspace {...data} />
    
    </>
  );
}
