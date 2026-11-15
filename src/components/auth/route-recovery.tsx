"use client";

import { useEffect, useMemo, useState } from "react";
import { HistoryBackButton } from "@/components/auth/history-back-button";
import { Button } from "@/components/ui/button";
import { classifyFailure, failureKindCopy, type FailureKind } from "@/lib/errors/failure-kind";

export function RouteRecovery({
  title,
  description,
  onRetry,
  reference,
  failureCode,
}: {
  title: string;
  description: string;
  onRetry: () => void;
  reference?: string;
  failureCode?: string | null;
}) {
  const [online, setOnline] = useState(true);
  const [retries, setRetries] = useState(0);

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

  const kind: FailureKind = useMemo(
    () =>
      classifyFailure({
        code: failureCode,
        message: `${title}. ${description}`,
        online,
      }),
    [description, failureCode, online, title],
  );
  const copy = failureKindCopy(kind);
  const boundedOut = retries >= 3;

  return (
    <main className="issm-login">
      <div
        className="w-full max-w-lg shrink-0 rounded-2xl border border-border bg-card p-6 text-left sm:p-8"
        role="alert"
      >
        <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {kind}
        </p>
        <h1 className="text-xl font-semibold sm:text-2xl">{title || copy.title}</h1>
        <p className="mt-3 text-muted-foreground">{description || copy.guidance}</p>
        <p className="mt-2 text-sm text-muted-foreground">{copy.guidance}</p>
        {reference ? (
          <p className="mt-2 text-xs text-muted-foreground">Reference {reference}</p>
        ) : null}
        {!online ? (
          <p className="mt-2 text-sm text-amber-800">
            You appear offline. Reconnect, then retry. Unfinished drafts are not finalized by this
            screen. You were not signed out by this error.
          </p>
        ) : null}
        {kind === "PERMISSION" ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Access Denied is a permission result. Your authenticated session remains unless an
            administrator revoked it.
          </p>
        ) : null}
        {boundedOut ? (
          <p className="mt-2 text-sm text-amber-800">
            Retry limit reached. Wait a moment, refresh the page, or return to a previous screen.
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() => {
              if (boundedOut || !online) return;
              setRetries((n) => n + 1);
              onRetry();
            }}
            disabled={!online || boundedOut || kind === "PERMISSION" || kind === "AUTH"}
          >
            {!online ? "Waiting for network" : boundedOut ? "Retry paused" : "Retry"}
          </Button>
          <HistoryBackButton />
        </div>
      </div>
    </main>
  );
}
