import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { NotificationPageBody } from "@/components/notifications/notification-page";
import { adminOpsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function SuperAdminNotificationsPage() {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  return (
    <AcademicsDeskPageChrome
      title="Notifications"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminOpsSubnav()}
      subnavAriaLabel="Operations"
    >
      <NotificationPageBody />
    </AcademicsDeskPageChrome>
  );
}
