import { AnnouncementsWorkspace } from "@/components/academic-announcements/announcements-workspace";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAnnouncementsListPage } from "@/server/services/academic-announcements/workspace";

export const dynamic = "force-dynamic";

export default async function FacultyAnnouncementsPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const data = await loadAnnouncementsListPage(session, "FACULTY");

  return (
    <AcademicsDeskPageChrome
      showBack={false}
      title="Announcements"
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <AnnouncementsWorkspace {...data} />
    </AcademicsDeskPageChrome>
  );
}
