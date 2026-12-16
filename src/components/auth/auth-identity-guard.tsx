"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  ACTIVE_AUTH_BROADCAST_CHANNEL,
  ACTIVE_AUTH_USER_STORAGE_KEY,
  broadcastActiveAuthUser,
  hasActiveAuthUserChanged,
  isLocalSignOutInProgress,
  parseStoredActiveAuthUser,
  type ActiveAuthIdentityMessage,
} from "@/lib/auth/active-identity-sync";
import { refreshBrowserSessionOnce } from "@/lib/supabase/browser-client";
import { getCurrentAuthUserIdAction } from "@/server/auth/actions";

const FOCUS_PROBE_MIN_INTERVAL_MS = 60_000;

type StaleReason = "switched" | "signed_out";

/**
 * One silent browser refresh before treating focus-probe UNAUTHENTICATED as logout.
 * Shared in-flight promise avoids stacking refreshes with other tabs/callers.
 */
async function trySilentSessionRefreshOnce(): Promise<"authenticated" | "unauthenticated" | "transient"> {
  return refreshBrowserSessionOnce();
}

/**
 * Ensures an open protected tab never keeps displaying permissions or user
 * chrome from a previous account after another tab in the same browser signs
 * in as a different user or signs out.
 *
 * Account-switch detection shows a blocking modal and waits for an explicit
 * reload. Auto-reload was removed — two tabs with different users previously
 * re-broadcast on every mount and called location.reload() in a ping-pong loop
 * (~1s full document reloads), making Faculty (and other) portals unusable.
 */
export function AuthIdentityGuard({
  renderedUserId,
  children,
}: {
  renderedUserId: string | null;
  children: ReactNode;
}) {
  const [staleReason, setStaleReason] = useState<StaleReason | null>(null);
  const blockedRef = useRef(false);
  const lastProbeAtRef = useRef(0);
  const refreshAttemptedRef = useRef(false);

  useEffect(() => {
    if (!renderedUserId) return;

    let cancelled = false;

    const blockForStaleIdentity = (reason: StaleReason) => {
      if (cancelled || blockedRef.current) return;
      blockedRef.current = true;
      setStaleReason(reason);
    };

    // If another tab already announced a different user, do not overwrite storage
    // or BroadcastChannel — that re-starts a cross-tab reload war.
    let skipAnnounce = false;
    try {
      const existing = parseStoredActiveAuthUser(
        window.localStorage.getItem(ACTIVE_AUTH_USER_STORAGE_KEY),
      );
      if (existing && hasActiveAuthUserChanged(renderedUserId, existing)) {
        skipAnnounce = true;
        blockForStaleIdentity("switched");
      }
    } catch {
      // ignore storage access failures
    }

    if (!skipAnnounce) {
      broadcastActiveAuthUser(renderedUserId);
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== ACTIVE_AUTH_USER_STORAGE_KEY) return;
      const observed = parseStoredActiveAuthUser(event.newValue);
      if (!observed) {
        if (isLocalSignOutInProgress()) return;
        blockForStaleIdentity("signed_out");
        return;
      }
      if (hasActiveAuthUserChanged(renderedUserId, observed)) {
        blockForStaleIdentity("switched");
      }
    };

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(ACTIVE_AUTH_BROADCAST_CHANNEL);
        channel.onmessage = (event: MessageEvent<ActiveAuthIdentityMessage>) => {
          const observed = event.data?.userId ?? null;
          if (!observed) {
            if (isLocalSignOutInProgress()) return;
            blockForStaleIdentity("signed_out");
            return;
          }
          if (hasActiveAuthUserChanged(renderedUserId, observed)) {
            blockForStaleIdentity("switched");
          }
        };
      } catch {
        channel = null;
      }
    }

    const probeServerIdentity = async () => {
      if (cancelled || blockedRef.current) return;
      const now = Date.now();
      if (now - lastProbeAtRef.current < FOCUS_PROBE_MIN_INTERVAL_MS) return;
      lastProbeAtRef.current = now;

      try {
        let probe = await getCurrentAuthUserIdAction();
        if (cancelled || blockedRef.current) return;
        if (probe.status === "transient") return;

        if (probe.status === "unauthenticated") {
          // One silent refresh per tab lifetime before treating as signed out.
          if (!refreshAttemptedRef.current) {
            refreshAttemptedRef.current = true;
            const refreshResult = await trySilentSessionRefreshOnce();
            if (cancelled || blockedRef.current) return;
            if (refreshResult !== "authenticated") return;
            probe = await getCurrentAuthUserIdAction();
            if (cancelled || blockedRef.current) return;
            if (probe.status === "transient") return;
            if (probe.status === "authenticated" && probe.userId) {
              if (hasActiveAuthUserChanged(renderedUserId, probe.userId)) {
                blockForStaleIdentity("switched");
              }
            }
            return;
          }
          return;
        }

        if (hasActiveAuthUserChanged(renderedUserId, probe.userId)) {
          blockForStaleIdentity("switched");
        }
      } catch {
        // Transient client/network failure — do not reload or disrupt work.
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void probeServerIdentity();
      }
    };

    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (channel) {
        try {
          channel.close();
        } catch {
          // Ignore close errors.
        }
      }
    };
  }, [renderedUserId]);

  return (
    <>
      {children}
      {staleReason ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="issm-identity-sync-title"
          aria-describedby="issm-identity-sync-body"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-xl">
            <h2 id="issm-identity-sync-title" className="text-base font-semibold text-foreground">
              {staleReason === "signed_out"
                ? "Signed out in another tab"
                : "Active account changed in another tab"}
            </h2>
            <p id="issm-identity-sync-body" className="mt-2 text-sm text-muted-foreground">
              {staleReason === "signed_out"
                ? "Your session ended in another tab. Continue to sign-in when you are ready."
                : "Another account signed in on this browser. Reload this tab when you want permissions and workspace data to match the active session."}
            </p>
            <div className="mt-4 flex justify-end">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (staleReason === "signed_out") {
                    window.location.replace("/login?reason=signed_out");
                  } else {
                    window.location.reload();
                  }
                }}
              >
                {staleReason === "signed_out" ? "Return to sign in" : "Reload now"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
