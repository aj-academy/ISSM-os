import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { NotificationInbox } from "@/components/notifications/notification-inbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { listOwnNotifications } from "@/server/services/notifications/inbox";

export async function NotificationPageBody() {
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const items = configured
    ? await listOwnNotifications().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Notifications could not be loaded.";
        return [];
      })
    : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Inbox</CardTitle>
        <CardDescription>Your notifications only. Newest first.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        <NotificationInbox items={items} />
      </CardContent>
    </Card>
  );
}
