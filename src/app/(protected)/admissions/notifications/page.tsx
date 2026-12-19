import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsNotificationsHistory } from "@/components/notifications/admissions-notifications-history";
import { AdmissionsNotificationsManager } from "@/components/notifications/admissions-notifications-manager";
import { canCreateAdmissionsNotification } from "@/lib/admissions/admissions-notifications";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  listAdmissionsNotificationRecipients,
  listSentAdmissionsNotifications,
} from "@/server/services/admissions/notifications";
import {
  isNotificationsEnabledForCurrentUser,
  listAdmissionsNotificationSourceOptions,
} from "@/server/services/notifications/v1-inbox";

export const dynamic = "force-dynamic";

export default async function AdmissionsNotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const params = await searchParams;
  const notice = typeof params.notice === "string" ? params.notice : null;
  const canCreate = canCreateAdmissionsNotification(ctx.admissionsRole);

  const [enabled, sourceOptions, recipients, sentNotifications] = await Promise.all([
    isNotificationsEnabledForCurrentUser(),
    listAdmissionsNotificationSourceOptions().catch(() => []),
    canCreate ? listAdmissionsNotificationRecipients().catch(() => []) : Promise.resolve([]),
    canCreate ? listSentAdmissionsNotifications(30).catch(() => []) : Promise.resolve([]),
  ]);

  return (
    <>
      <ShellPageChrome
        pageTitle="Notifications"
        pageSubtitle={
          canCreate
            ? "Check Admissions alerts and send team notifications"
            : "Admissions alerts, follow-ups, and updates"
        }
      />
      {canCreate ? (
        <AdmissionsNotificationsManager
          initialRecipients={recipients}
          initialSent={sentNotifications}
        />
      ) : null}
      <AdmissionsNotificationsHistory
        enabled={enabled}
        initialNotice={notice}
        sourceOptions={sourceOptions}
      />
    </>
  );
}
