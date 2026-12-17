import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { NotificationPageBody } from "@/components/notifications/notification-page";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function StudentNotificationsPage() {
  await guardRoleRoute(["STUDENT"]);
  return (
    <AcademicsDeskPageChrome
      title="Notifications"
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
    >
      <NotificationPageBody />
    </AcademicsDeskPageChrome>
  );
}
