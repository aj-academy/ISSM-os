"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AdmissionsError({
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
      <h2 className="text-lg font-semibold tracking-tight">
        This Admissions page could not be loaded.
      </h2>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
        A temporary error occurred. Retry this page, or return to the Command Center.
      </p>
      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <Button type="button" onClick={() => reset()}>
          Retry
        </Button>
        <Button variant="outline" asChild>
          <Link href="/admissions/dashboard">Back to dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
