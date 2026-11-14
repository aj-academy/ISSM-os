import { Suspense } from "react";
import { SessionInactivityGuard } from "@/components/auth/session-inactivity-guard";
import { SessionResumeNotice } from "@/components/auth/session-resume-notice";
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

  // Prefer main (#347) SessionInactivityGuard + resume notice over Batch-1 PlatformResilienceRoot
  // to avoid dual banners. Draft/autosave Batch work remains available via shared draft modules.
  return (
    <SessionInactivityGuard>
      <Suspense fallback={null}>
        <SessionResumeNotice />
      </Suspense>
      {children}
    </SessionInactivityGuard>
  );
}
