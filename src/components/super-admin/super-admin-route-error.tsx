"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * Super Admin segment error. The page slot is replaced by this view, so an
 * empty dataset is not rendered underneath it.
 */
export function SuperAdminRouteError({
  error: _error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-[var(--issm-radius)] border border-border bg-card p-6 shadow-[var(--issm-shadow)]"
    >
      <h2 className="text-lg font-semibold tracking-tight">This Super Admin page could not be loaded.</h2>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
        Retry this page, or return to the Super Admin dashboard.
      </p>
      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <Button type="button" onClick={() => reset()}>
          Retry
        </Button>
        <Button variant="outline" asChild>
          <Link href="/super-admin/dashboard">Back to dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
