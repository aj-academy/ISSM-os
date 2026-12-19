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
      title="Unable to load page"
      description="This page could not be loaded. Please retry. Your session and account settings were not affected."
      onRetry={reset}
      reference={reference || undefined}
    />
  );
}
