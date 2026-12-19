import { Suspense } from "react";
import { AuthIdentityGuard } from "@/components/auth/auth-identity-guard";
import { SessionInactivityGuard } from "@/components/auth/session-inactivity-guard";
import { SessionResumeNotice } from "@/components/auth/session-resume-notice";
import { IssmFeedbackProvider } from "@/components/feedback/issm-feedback-provider";
import { AdmissionsNotificationProvider } from "@/components/notifications/admissions-notification-provider";
import { DailyMoodCheckinDialog } from "@/components/wellbeing/daily-mood-checkin-dialog";
import { isNotificationsEnabled, isWebPushEnabled } from "@/lib/notifications/v1-config";
import { getServerEnv } from "@/lib/env/server";
import { isStaffMoodCheckinEnabled } from "@/lib/wellbeing/staff-mood-feature";
import { requireActiveUser } from "@/server/authz/require-user";
import { settleRouteAuthFailure } from "@/server/authz/settle-auth-failure";
export const dynamic = "force-dynamic";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let renderedUserId: string | null = null;
  let institutionId = "";
  // Gate by the master notifications flag so faculty/student desks do not spam
  // /api/notifications/realtime-token with FEATURE_DISABLED 404s when the feature is off.
  let notificationsEnabled = false;
  try {
    const session = await requireActiveUser();
    renderedUserId = session.user.id;
    institutionId = session.user.institution_id ?? "";
    notificationsEnabled =
      isNotificationsEnabled() && Boolean(renderedUserId && institutionId);
  } catch (error) {
    await settleRouteAuthFailure(error, "SMART");
  }

  const webPushEnabled = notificationsEnabled && isWebPushEnabled();
  const vapidPublicKey = webPushEnabled ? getServerEnv().VAPID_PUBLIC_KEY.trim() || null : null;

  const moodCheckinEnabled = isStaffMoodCheckinEnabled();

  return (
    <AuthIdentityGuard renderedUserId={renderedUserId}>
      <SessionInactivityGuard>
        <IssmFeedbackProvider>
          <AdmissionsNotificationProvider
            enabled={notificationsEnabled && Boolean(renderedUserId && institutionId)}
            webPushEnabled={webPushEnabled}
            vapidPublicKey={vapidPublicKey}
            userId={renderedUserId ?? ""}
            institutionId={institutionId}
          >
            <Suspense fallback={null}>
              <SessionResumeNotice />
            </Suspense>
            {children}
            {moodCheckinEnabled ? <DailyMoodCheckinDialog /> : null}
          </AdmissionsNotificationProvider>
        </IssmFeedbackProvider>
      </SessionInactivityGuard>
    </AuthIdentityGuard>
  );
}
