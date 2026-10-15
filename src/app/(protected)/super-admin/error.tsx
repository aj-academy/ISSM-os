"use client";

import { SuperAdminRouteError } from "@/components/super-admin/super-admin-route-error";

export default function SuperAdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <SuperAdminRouteError error={error} reset={reset} />;
}
