import { coordinatorNavLinks } from "@/components/layout/app-nav-links";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RoleNav } from "@/components/layout/role-nav";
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
      nav={<RoleNav current="notifications" links={coordinatorNavLinks} />}
    >
      <NotificationPageBody />
    </DashboardShell>
  );
}
