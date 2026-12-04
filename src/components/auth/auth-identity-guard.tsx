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
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser-client";
import { getCurrentAuthUserIdAction } from "@/server/auth/actions";

const FOCUS_PROBE_MIN_INTERVAL_MS = 60_000;

type StaleReason = "switched" | "signed_out";

/**
 * One silent browser refresh before treating focus-probe UNAUTHENTICATED as logout.
 * Avoids false "signed out" redirects when the access token expired but refresh is valid.
 */
async function trySilentSessionRefreshOnce(): Promise<"authenticated" | "unauthenticated" | "transient"> {
  if (!isPublicSupabaseConfigured()) return "transient";
  try {
    const supabase = createBrowserSupabaseClient();
    const { data, error } = await supabase.auth.refreshSession();
    if (error) {
      const code = String((error as { code?: string }).code ?? "").toLowerCase();
      // Only a missing/revoked refresh token is a real sign-out. Timeouts and
      // generic Auth wording must not bounce the user to login.
      if (code === "refresh_token_not_found" || code === "session_not_found") {
        return "unauthenticated";
      }
      return "transient";
    }
    if (data.session?.user?.id) return "authenticated";
    return "transient";
  } catch {
    return "transient";
  }
}

/**
 * Ensures an open protected tab never keeps displaying permissions or user
 * chrome from a previous account after another tab in the same browser signs
 * in as a different user or signs out.
 *
 * Always active inside the protected layout (independent of session-policy flags).
 * Never logs out or reloads on transient network errors.
 */
export function AuthIdentityGuard({
  renderedUserId,
  children,
}: {
  renderedUserId: string | null;
  children: ReactNode;
}) {
  const [staleReason, setStaleReason] = useState<StaleReason | null>(null);
  const reloadingRef = useRef(false);
  const lastProbeAtRef = useRef(0);
  const refreshAttemptedRef = useRef(false);

  useEffect(() => {
    if (!renderedUserId) return;

    let cancelled = false;

    const triggerSyncReload = (observedUserId: string | null) => {
      if (cancelled || reloadingRef.current) return;
      if (!observedUserId && isLocalSignOutInProgress()) return;
      reloadingRef.current = true;
      setStaleReason(observedUserId ? "switched" : "signed_out");
      if (!observedUserId) {
        window.location.replace("/login?reason=signed_out");
        return;
      }
      window.location.reload();
    };

    // Announce this tab's authenticated user to any other open tabs on mount.
    broadcastActiveAuthUser(renderedUserId);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== ACTIVE_AUTH_USER_STORAGE_KEY) return;
      const observed = parseStoredActiveAuthUser(event.newValue);
      if (hasActiveAuthUserChanged(renderedUserId, observed)) {
        triggerSyncReload(observed);
      }
    };

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(ACTIVE_AUTH_BROADCAST_CHANNEL);
        channel.onmessage = (event: MessageEvent<ActiveAuthIdentityMessage>) => {
          const observed = event.data?.userId ?? null;
          if (hasActiveAuthUserChanged(renderedUserId, observed)) {
            triggerSyncReload(observed);
          }
        };
      } catch {
        channel = null;
      }
    }

    const probeServerIdentity = async () => {
      if (cancelled || reloadingRef.current) return;
      const now = Date.now();
      if (now - lastProbeAtRef.current < FOCUS_PROBE_MIN_INTERVAL_MS) return;
      lastProbeAtRef.current = now;

      try {
        let probe = await getCurrentAuthUserIdAction();
        if (cancelled || reloadingRef.current) return;
        if (probe.status === "transient") return;

        if (probe.status === "unauthenticated") {
          // One silent refresh per tab lifetime before treating as signed out.
          if (!refreshAttemptedRef.current) {
            refreshAttemptedRef.current = true;
            const refreshResult = await trySilentSessionRefreshOnce();
            if (cancelled || reloadingRef.current) return;
            if (refreshResult !== "authenticated") return;
            probe = await getCurrentAuthUserIdAction();
            if (cancelled || reloadingRef.current) return;
            if (probe.status === "transient") return;
            if (probe.status === "authenticated" && probe.userId) {
              if (hasActiveAuthUserChanged(renderedUserId, probe.userId)) {
                triggerSyncReload(probe.userId);
              }
            }
            return;
          }
          return;
        }

        if (hasActiveAuthUserChanged(renderedUserId, probe.userId)) {
          triggerSyncReload(probe.userId);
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
                ? "Your session ended in another tab. Reloading to return to sign-in."
                : "Another account signed in on this browser. Reloading this tab so permissions and workspace data match the active session."}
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
