import { Suspense } from "react";
import { SessionInactivityGuard } from "@/components/auth/session-inactivity-guard";
import { SessionResumeNotice } from "@/components/auth/session-resume-notice";
import { DailyMoodCheckinDialog } from "@/components/wellbeing/daily-mood-checkin-dialog";
import { requireActiveUser } from "@/server/authz/require-user";
import { settleRouteAuthFailure } from "@/server/authz/settle-auth-failure";

export const dynamic = "force-dynamic";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  try {
    await requireActiveUser();
  } catch (error) {
    await settleRouteAuthFailure(error, "SMART");
  }

  return (
    <SessionInactivityGuard>
      <Suspense fallback={null}>
        <SessionResumeNotice />
      </Suspense>
      {children}
      <DailyMoodCheckinDialog />
    </SessionInactivityGuard>
  );
}
