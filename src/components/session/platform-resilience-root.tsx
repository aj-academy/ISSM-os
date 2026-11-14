"use client";

import type { ReactNode } from "react";
import { SessionContinuityProvider } from "@/components/session/session-continuity-provider";
import { SessionExpiryBanner } from "@/components/session/session-expiry-banner";

/**
 * Platform-wide session continuity + expiry UX for authenticated shells.
 */
export function PlatformResilienceRoot({
  children,
  platformRoles,
  admissionsRole,
  isVendor,
  loginScopePath,
}: {
  children: ReactNode;
  platformRoles?: string[];
  admissionsRole?: string | null;
  isVendor?: boolean;
  loginScopePath?: string;
}) {
  return (
    <SessionContinuityProvider
      platformRoles={platformRoles}
      admissionsRole={admissionsRole}
      isVendor={isVendor}
      loginScopePath={loginScopePath}
    >
      <SessionExpiryBanner />
      {children}
    </SessionContinuityProvider>
  );
}
