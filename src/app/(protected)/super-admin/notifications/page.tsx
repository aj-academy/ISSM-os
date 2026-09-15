import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { NotificationPageBody } from "@/components/notifications/notification-page";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function SuperAdminNotificationsPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  return (
    <DashboardShell
      title="Notifications"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="notifications" />}
    >
      <NotificationPageBody />
    </DashboardShell>
  );
}
