"use client";

import { HistoryBackButton } from "@/components/auth/history-back-button";
import { Button } from "@/components/ui/button";

export function RouteRecovery({
  title,
  description,
  onRetry,
  reference,
}: {
  title: string;
  description: string;
  onRetry: () => void;
  reference?: string;
}) {
  return (
    <main className="issm-login">
      <div className="w-full max-w-lg shrink-0 rounded-2xl border border-border bg-card p-6 text-left sm:p-8" role="alert">
        <h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
        <p className="mt-3 text-muted-foreground">{description}</p>
        {reference ? (
          <p className="mt-2 text-xs text-muted-foreground">Reference {reference}</p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <Button type="button" onClick={onRetry}>
            Retry
          </Button>
          <HistoryBackButton />
        </div>
      </div>
    </main>
  );
}
