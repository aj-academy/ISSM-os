"use client";

import { RouteRecovery } from "@/components/auth/route-recovery";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const reference = error.digest?.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  return (
    <RouteRecovery
      title="This page could not be loaded"
      description="The page stayed where you were. Retry to load it again. This is a data or rendering failure, not an access denial, and nothing about your account was changed."
      onRetry={reset}
      reference={reference || undefined}
    />
  );
}
