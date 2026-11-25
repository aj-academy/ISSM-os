import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsNotificationSettings } from "@/components/notifications/admissions-notification-settings";
import { getServerEnv } from "@/lib/env/server";
import { isNotificationsEnabled, isWebPushEnabled } from "@/lib/notifications/v1-config";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";

export const dynamic = "force-dynamic";

export default async function AdmissionsNotificationSettingsPage() {
  await guardAdmissionsStaffRoute();
  const enabled = isNotificationsEnabled();
  const webPushEnabled = isWebPushEnabled();
  const vapidPublicKey = webPushEnabled ? getServerEnv().VAPID_PUBLIC_KEY.trim() || null : null;

  return (
    <>
      <ShellPageChrome
        pageTitle="Notification Settings"
        pageSubtitle="Preferences and device push subscriptions"
      />
      <AdmissionsNotificationSettings
        enabled={enabled}
        webPushEnabled={webPushEnabled}
        vapidPublicKey={vapidPublicKey}
      />
    </>
  );
}
