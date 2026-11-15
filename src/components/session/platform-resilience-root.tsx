"use client";

import type { ReactNode } from "react";
import { SessionContinuityProvider } from "@/components/session/session-continuity-provider";
import { SessionExpiryBanner } from "@/components/session/session-expiry-banner";

/**
 * NON-AUTHORITATIVE Batch-1 shell — do not mount alongside SessionInactivityGuard.
 *
 * Authoritative controller: `SessionInactivityGuard` (#347) in protected/vendor layouts.
 * Network recovery, expiry warnings, local logout, and activity tracking live there.
 * This module remains for reference / optional isolated experiments only.
 * Mounting both creates dual timers, dual banners, and competing logout paths.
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
