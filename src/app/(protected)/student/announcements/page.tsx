import { AnnouncementsWorkspace } from "@/components/academic-announcements/announcements-workspace";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAnnouncementsListPage } from "@/server/services/academic-announcements/workspace";

export const dynamic = "force-dynamic";

export default async function StudentAnnouncementsPage() {
  const session = await guardRoleRoute(["STUDENT"]);
  const data = await loadAnnouncementsListPage(session, "STUDENT");

  return (
    <AcademicsDeskPageChrome
      title="Announcements"
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
    >
      <AnnouncementsWorkspace {...data} />
    </AcademicsDeskPageChrome>
  );
}
