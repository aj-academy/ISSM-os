import { Suspense, type ReactNode } from "react";
import { SessionInactivityGuard } from "@/components/auth/session-inactivity-guard";
import { SessionResumeNotice } from "@/components/auth/session-resume-notice";
import { IssmFeedbackProvider } from "@/components/feedback/issm-feedback-provider";
import { VendorShell } from "@/components/vendor-portal/vendor-shell";
import { guardVendorPortalRoute } from "@/server/authz/vendor-portal";

export const dynamic = "force-dynamic";

export default async function VendorPortalLayout({ children }: { children: ReactNode }) {
  const ctx = await guardVendorPortalRoute();
  return (
    <SessionInactivityGuard>
      <IssmFeedbackProvider>
        <Suspense fallback={null}>
          <SessionResumeNotice />
        </Suspense>
        <VendorShell
          vendorName={ctx.vendor.name}
          userName={ctx.session.user.full_name}
        >
          {children}
        </VendorShell>
      </IssmFeedbackProvider>
    </SessionInactivityGuard>
  );
}
