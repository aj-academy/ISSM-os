import { AnnouncementsWorkspace } from "@/components/academic-announcements/announcements-workspace";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAnnouncementsListPage } from "@/server/services/academic-announcements/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAnnouncementsPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadAnnouncementsListPage(session, "FACULTY_COORDINATOR");

  return (
    <AcademicsDeskPageChrome
      title="Announcements"
      backFallbackHref={academicsPath("/academics/coordinator")}
    >
      <AnnouncementsWorkspace {...data} />
    </AcademicsDeskPageChrome>
  );
}
