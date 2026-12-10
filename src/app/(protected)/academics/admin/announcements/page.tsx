import { AnnouncementsWorkspace } from "@/components/academic-announcements/announcements-workspace";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAnnouncementsListPage } from "@/server/services/academic-announcements/workspace";

export const dynamic = "force-dynamic";

export default async function AdminAnnouncementsPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const data = await loadAnnouncementsListPage(session, "ACADEMIC_ADMIN");

  return (
    <AcademicsDeskPageChrome title="Announcements" backFallbackHref="/academics/admin">
      <AnnouncementsWorkspace {...data} />
    </AcademicsDeskPageChrome>
  );
}
