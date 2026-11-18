import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsNotificationsHistory } from "@/components/notifications/admissions-notifications-history";
import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";

export const dynamic = "force-dynamic";

export default async function AdmissionsNotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardAdmissionsStaffRoute();
  const params = await searchParams;
  const notice = typeof params.notice === "string" ? params.notice : null;
  const enabled = isNotificationsEnabled();

  return (
    <>
      <ShellPageChrome
        pageTitle="Notifications"
        pageSubtitle="Admissions alerts, follow-ups, and updates"
      />
      <AdmissionsNotificationsHistory enabled={enabled} initialNotice={notice} />
    </>
  );
}
