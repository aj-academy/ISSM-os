import { DashboardShell } from "@/components/layout/dashboard-shell";
import { NotificationPageBody } from "@/components/notifications/notification-page";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function CoordinatorNotificationsPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  return (
    <DashboardShell
      title="Notifications"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="notifications"
    >
      <NotificationPageBody />
    </DashboardShell>
  );
}
