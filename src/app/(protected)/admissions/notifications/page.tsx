import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsNotificationsHistory } from "@/components/notifications/admissions-notifications-history";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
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
  await guardAdmissionsStaffRoute();
  const params = await searchParams;
  const notice = typeof params.notice === "string" ? params.notice : null;
  const [enabled, sourceOptions] = await Promise.all([
    isNotificationsEnabledForCurrentUser(),
    listAdmissionsNotificationSourceOptions().catch(() => []),
  ]);

  return (
    <>
      <ShellPageChrome
        pageTitle="Notifications"
        pageSubtitle="Admissions alerts, follow-ups, and updates"
      />
      <AdmissionsNotificationsHistory
        enabled={enabled}
        initialNotice={notice}
        sourceOptions={sourceOptions}
      />
    </>
  );
}
