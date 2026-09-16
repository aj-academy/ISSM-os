import { DashboardShell } from "@/components/layout/dashboard-shell";
import { NotificationPageBody } from "@/components/notifications/notification-page";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function StudentNotificationsPage() {
  const session = await guardRoleRoute(["STUDENT"]);
  return (
    <DashboardShell
      title="Notifications"
      roleLabel="Student"
      userName={session.user.full_name}
      sidebarCurrent="notifications"
    >
      <NotificationPageBody />
    </DashboardShell>
  );
}
