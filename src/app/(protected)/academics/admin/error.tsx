"use client";

import { RouteRecovery } from "@/components/auth/route-recovery";

/**
 * Academics Admin segment error boundary.
 * Keeps module chrome mounted and avoids a full-app crash for data/render failures
 * (timeouts, aborted transactions) that previously surfaced as "This page could not be loaded".
 */
export default function AcademicsAdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const reference = error.digest?.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  return (
    <RouteRecovery
      title="Unable to load this Academics page"
      description="A temporary data or rendering failure stopped this screen. Your place in the module is unchanged. Retry to reload only this page — nothing about your account was changed."
      onRetry={reset}
      reference={reference || undefined}
    />
  );
}
