import { studentNavLinks } from "@/components/layout/app-nav-links";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RoleNav } from "@/components/layout/role-nav";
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
      nav={<RoleNav current="notifications" links={studentNavLinks} />}
    >
      <NotificationPageBody />
    </DashboardShell>
  );
}
