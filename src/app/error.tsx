"use client";

import { RouteRecovery } from "@/components/auth/route-recovery";

export default function AppError({
  error: _error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteRecovery
      title="This page could not be loaded"
      description="The page stayed where you were. Retry to load it again. Nothing about your account was changed."
      onRetry={reset}
    />
  );
}
