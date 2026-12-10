import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { NotificationPageBody } from "@/components/notifications/notification-page";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function CoordinatorNotificationsPage() {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  return (
    <AcademicsDeskPageChrome
      title="Notifications"
      backFallbackHref={academicsPath("/academics/coordinator")}
    >
      <NotificationPageBody />
    </AcademicsDeskPageChrome>
  );
}
