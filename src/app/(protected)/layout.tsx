import { Suspense } from "react";
import { AuthIdentityGuard } from "@/components/auth/auth-identity-guard";
import { SessionInactivityGuard } from "@/components/auth/session-inactivity-guard";
import { SessionResumeNotice } from "@/components/auth/session-resume-notice";
import { IssmFeedbackProvider } from "@/components/feedback/issm-feedback-provider";
import { DailyMoodCheckinDialog } from "@/components/wellbeing/daily-mood-checkin-dialog";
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
  try {
    const session = await requireActiveUser();
    renderedUserId = session.user.id;
  } catch (error) {
    await settleRouteAuthFailure(error, "SMART");
  }

  const moodCheckinEnabled = isStaffMoodCheckinEnabled();

  return (
    <AuthIdentityGuard renderedUserId={renderedUserId}>
      <SessionInactivityGuard>
        <IssmFeedbackProvider>
          <Suspense fallback={null}>
            <SessionResumeNotice />
          </Suspense>
          {children}
          {moodCheckinEnabled ? <DailyMoodCheckinDialog /> : null}
        </IssmFeedbackProvider>
      </SessionInactivityGuard>
    </AuthIdentityGuard>
  );
}
