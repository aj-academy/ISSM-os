import { NotificationPageBody } from "@/components/notifications/notification-page";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function CoordinatorNotificationsPage() {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  return (
    <>

      <NotificationPageBody />
    
    </>
  );
}
