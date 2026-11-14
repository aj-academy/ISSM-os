"use client";

import { useEffect, useState } from "react";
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
  const [online, setOnline] = useState(true);

  useEffect(() => {
    function sync() {
      setOnline(navigator.onLine);
    }
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  return (
    <main className="issm-login">
      <div
        className="w-full max-w-lg shrink-0 rounded-2xl border border-border bg-card p-6 text-left sm:p-8"
        role="alert"
      >
        <h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
        <p className="mt-3 text-muted-foreground">{description}</p>
        {reference ? (
          <p className="mt-2 text-xs text-muted-foreground">Reference {reference}</p>
        ) : null}
        {!online ? (
          <p className="mt-2 text-sm text-amber-800">
            You appear offline. Reconnect, then retry. Unfinished drafts are not finalized by this
            screen. You were not signed out by this error.
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <Button type="button" onClick={onRetry} disabled={!online}>
            {online ? "Retry" : "Waiting for network"}
          </Button>
          <HistoryBackButton />
        </div>
      </div>
    </main>
  );
}
