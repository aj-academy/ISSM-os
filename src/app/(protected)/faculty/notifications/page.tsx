import { DashboardShell } from "@/components/layout/dashboard-shell";
import { NotificationPageBody } from "@/components/notifications/notification-page";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function FacultyNotificationsPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  return (
    <DashboardShell
      title="Notifications"
      roleLabel="Faculty"
      userName={session.user.full_name}
      sidebarCurrent="notifications"
    >
      <NotificationPageBody />
    </DashboardShell>
  );
}
