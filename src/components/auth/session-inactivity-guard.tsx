"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  continueSessionAction,
  getSessionPolicySnapshotAction,
  logoutAction,
  touchSessionActivityAction,
  type SessionPolicySnapshot,
} from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import {
  ACTIVITY_STORAGE_KEY,
  INACTIVITY_LIMIT_MS,
  idlePhase,
  isIdleGuardEnabled,
  remainingIdleMs,
  type IdlePhase,
} from "@/lib/auth/inactivity-policy";
import { isSessionPolicyEnabled } from "@/lib/auth/session-policy";
import { isLocalSignOutInProgress } from "@/lib/auth/active-identity-sync";
import {
  decideSessionGuardAction,
  isGenuineUserActivityEvent,
  sessionValidationCopy,
  type SessionValidationStatus,
} from "@/lib/auth/session-validation";
import { loginHrefWithReturn, safeReturnPath } from "@/lib/modules/paths";
import { withAuthReason, type AuthReasonCode } from "@/lib/session/auth-reasons";

const CHECK_MS = 15_000;
const ACTIVITY_TOUCH_MS = 60_000;
const MAX_SCHEDULED_RETRIES = 5;
const BASE_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;

function readLastActivity(now: number) {
  const raw = Number(window.localStorage.getItem(ACTIVITY_STORAGE_KEY));
  if (!Number.isFinite(raw) || raw <= 0) {
    window.localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
    return now;
  }
  return raw;
}

function writeActivity(now: number) {
  window.localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
}

function resumeHref(pathname: string, reason: AuthReasonCode = "session_expired") {
  const search = typeof window !== "undefined" ? window.location.search : "";
  return withAuthReason(
    loginHrefWithReturn(safeReturnPath(`${pathname}${search}`)),
    reason,
  );
}

function statusFromSnapshot(snapshot: SessionPolicySnapshot): SessionValidationStatus {
  return snapshot.status;
}

/**
 * Authoritative session-policy controller (#347 shell).
 * Absolute + idle policy when NEXT_PUBLIC_ISSM_SESSION_POLICY=1.
 * Legacy idle-only mode remains behind NEXT_PUBLIC_ISSM_IDLE_GUARD=1.
 *
 * Batch-1 PlatformResilienceRoot / SessionContinuityProvider stay unmounted
 * to avoid dual timers, dual banners, and competing logout paths.
 * Network recovery from Batch-1 is integrated here instead.
 *
 * Access-token renewal and background policy polls are NOT user activity and
 * must never extend idle beyond server-stamped activity cookies.
 */
export function SessionInactivityGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const [policyEnabled] = useState(() => isSessionPolicyEnabled());
  const [legacyIdleEnabled] = useState(() => !policyEnabled && isIdleGuardEnabled());
  const [phase, setPhase] = useState<IdlePhase>("active");
  const [remainingMs, setRemainingMs] = useState(INACTIVITY_LIMIT_MS);
  const [snapshot, setSnapshot] = useState<SessionPolicySnapshot | null>(null);
  const [reconnectStatus, setReconnectStatus] = useState<SessionValidationStatus | null>(
    null,
  );
  const [retrying, setRetrying] = useState(false);
  const consecutiveTransient = useRef(0);
  const retryTimer = useRef<number | null>(null);
  const forcingReauth = useRef(false);

  useEffect(() => {
    if (!policyEnabled) return;

    let stopped = false;
    let lastTouch = 0;

    const clearRetryTimer = () => {
      if (retryTimer.current != null) {
        window.clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }
    };

    const forceReauth = (reason: AuthReasonCode = "session_expired") => {
      if (stopped || forcingReauth.current || isLocalSignOutInProgress()) return;
      forcingReauth.current = true;
      clearRetryTimer();
      void logoutAction({ scope: "local" })
        .catch(() => undefined)
        .finally(() => {
          router.replace(resumeHref(pathname, reason));
        });
    };

    const refreshRef: { current: () => Promise<void> } = { current: async () => undefined };

    const scheduleReconnect = (delayMs: number) => {
      clearRetryTimer();
      if (stopped || consecutiveTransient.current >= MAX_SCHEDULED_RETRIES) {
        setRetrying(false);
        return;
      }
      setRetrying(true);
      retryTimer.current = window.setTimeout(() => {
        void refreshRef.current();
      }, delayMs);
    };

    const refresh = async () => {
      if (stopped || forcingReauth.current || isLocalSignOutInProgress()) return;
      let next: SessionPolicySnapshot;
      try {
        next = await getSessionPolicySnapshotAction();
      } catch {
        // Client-side transport failure ΓÇö never logout.
        consecutiveTransient.current += 1;
        const decision = decideSessionGuardAction({
          status: "network",
          consecutiveTransientFailures: consecutiveTransient.current,
          maxScheduledRetries: MAX_SCHEDULED_RETRIES,
          baseRetryDelayMs: BASE_RETRY_MS,
          maxRetryDelayMs: MAX_RETRY_MS,
        });
        setReconnectStatus("network");
        if (decision.action === "reconnect") {
          scheduleReconnect(decision.retryDelayMs);
        }
        return;
      }
      if (stopped) return;

      const status = statusFromSnapshot(next);
      const decision = decideSessionGuardAction({
        status,
        consecutiveTransientFailures: consecutiveTransient.current,
        maxScheduledRetries: MAX_SCHEDULED_RETRIES,
        baseRetryDelayMs: BASE_RETRY_MS,
        maxRetryDelayMs: MAX_RETRY_MS,
      });

      if (decision.action === "force_reauth" || next.requiresReauth) {
        // A missing session during a busy page load is often a token race.
        // Confirm once before signing the user out. Real expiry still signs out.
        if (next.status === "unauthenticated" && consecutiveTransient.current < 1) {
          consecutiveTransient.current += 1;
          setReconnectStatus("unauthenticated");
          scheduleReconnect(BASE_RETRY_MS);
          return;
        }
        setSnapshot(next);
        setReconnectStatus(null);
        setRetrying(false);
        const reason: AuthReasonCode =
          (decision.action === "force_reauth" && decision.reason === "revoked") ||
          next.status === "revoked"
            ? "revoked"
            : "session_expired";
        forceReauth(reason);
        return;
      }

      if (decision.action === "reconnect") {
        consecutiveTransient.current += 1;
        setReconnectStatus(status);
        // Do not overwrite a prior healthy snapshot with unreachable ΓÇö preserve UI state.
        setSnapshot((prev) => prev ?? next);
        scheduleReconnect(decision.retryDelayMs);
        return;
      }

      consecutiveTransient.current = 0;
      clearRetryTimer();
      setRetrying(false);
      setReconnectStatus(null);
      setSnapshot(next);
    };
    refreshRef.current = refresh;

    const markActivity = (event: Event) => {
      if (!isGenuineUserActivityEvent(event.type)) return;
      const now = Date.now();
      if (now - lastTouch < ACTIVITY_TOUCH_MS) return;
      lastTouch = now;
      void touchSessionActivityAction().then((result) => {
        if (result.requiresReauth && result.status !== "unauthenticated") {
          forceReauth(result.status === "revoked" ? "revoked" : "session_expired");
          return;
        }
        if (result.requiresReauth) {
          void refresh();
          return;
        }
        if (!result.ok) {
          // Transient activity-touch failure: re-validate without claiming logout.
          void refresh();
        }
      });
    };

    const onOnline = () => {
      consecutiveTransient.current = 0;
      void refresh();
    };

    void refresh();
    const timer = window.setInterval(() => {
      // Background policy poll ΓÇö not user activity.
      void refresh();
    }, CHECK_MS);
    window.addEventListener("pointerdown", markActivity);
    window.addEventListener("keydown", markActivity);
    window.addEventListener("touchstart", markActivity);
    window.addEventListener("online", onOnline);

    return () => {
      stopped = true;
      clearRetryTimer();
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", markActivity);
      window.removeEventListener("keydown", markActivity);
      window.removeEventListener("touchstart", markActivity);
      window.removeEventListener("online", onOnline);
    };
  }, [pathname, policyEnabled, router]);

  useEffect(() => {
    if (!legacyIdleEnabled) return;

    let stopped = false;

    const evaluate = () => {
      if (stopped) return;
      const now = Date.now();
      const last = readLastActivity(now);
      const next = idlePhase(last, now);
      setPhase(next);
      setRemainingMs(remainingIdleMs(last, now));
      if (next === "expired") {
        stopped = true;
        void logoutAction({ scope: "local" })
          .then(() => {
            router.replace(resumeHref(pathname));
          })
          .catch(() => {
            stopped = false;
            setPhase("warning");
          });
      }
    };

    const markActivity = (event: Event) => {
      if (!isGenuineUserActivityEvent(event.type)) return;
      if (stopped) return;
      const now = Date.now();
      const last = readLastActivity(now);
      if (idlePhase(last, now) === "expired") return;
      writeActivity(now);
      setPhase("active");
      setRemainingMs(remainingIdleMs(now, now));
    };

    evaluate();
    const timer = window.setInterval(evaluate, CHECK_MS);
    window.addEventListener("pointerdown", markActivity);
    window.addEventListener("keydown", markActivity);
    window.addEventListener("touchstart", markActivity);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", markActivity);
      window.removeEventListener("keydown", markActivity);
      window.removeEventListener("touchstart", markActivity);
    };
  }, [legacyIdleEnabled, pathname, router]);

  async function continueIdleSession() {
    try {
      const result = await continueSessionAction();
      if (result.requiresReauth) {
        void logoutAction({ scope: "local" })
          .catch(() => undefined)
          .finally(() => {
            router.replace(resumeHref(pathname));
          });
        return;
      }
      if (!result.ok) {
        // Temporary failure while continuing ΓÇö keep warning, do not logout.
        setReconnectStatus(result.status ?? "indeterminate");
        return;
      }
      setReconnectStatus(null);
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              ok: true,
              kind: "active",
              status: "active",
              requiresReauth: false,
              warningKind: undefined,
              remainingMs: undefined,
              absoluteExpiresAt: result.absoluteExpiresAt,
              idleExpiresAt: result.idleExpiresAt,
              canContinueIdle: true,
            }
          : prev,
      );
      if (legacyIdleEnabled) {
        const now = Date.now();
        writeActivity(now);
        setPhase("active");
        setRemainingMs(remainingIdleMs(now, now));
      }
    } catch {
      // Keep the warning visible if session validity cannot be checked.
      setReconnectStatus("indeterminate");
    }
  }

  function signInAgain() {
    if (isLocalSignOutInProgress()) return;
    void logoutAction({ scope: "local" })
      .catch(() => undefined)
      .finally(() => {
        router.replace(resumeHref(pathname, "session_expired"));
      });
  }

  function retryReconnect() {
    consecutiveTransient.current = 0;
    setRetrying(true);
    void getSessionPolicySnapshotAction()
      .then((next) => {
        if (next.requiresReauth) {
          signInAgain();
          return;
        }
        if (next.kind === "unreachable") {
          setReconnectStatus(next.status);
          setRetrying(false);
          return;
        }
        consecutiveTransient.current = 0;
        setReconnectStatus(null);
        setRetrying(false);
        setSnapshot(next);
      })
      .catch(() => {
        setReconnectStatus("network");
        setRetrying(false);
      });
  }

  if (!policyEnabled && !legacyIdleEnabled) {
    return children;
  }

  const policyWarning = policyEnabled && snapshot?.kind === "warning";
  const legacyWarning = legacyIdleEnabled && phase === "warning";
  const minutesLeft = Math.max(
    1,
    Math.ceil((policyWarning ? (snapshot?.remainingMs ?? 0) : remainingMs) / 60_000),
  );
  const absoluteWarning = policyWarning && snapshot?.warningKind === "absolute";
  const reconnectCopy = reconnectStatus ? sessionValidationCopy(reconnectStatus) : null;

  return (
    <>
      {children}
      {reconnectCopy ? (
        <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-4">
          <div
            role="status"
            aria-live="polite"
            aria-labelledby="issm-reconnect-title"
            aria-describedby="issm-reconnect-body"
            className="w-full max-w-md rounded-2xl border border-border bg-card p-4 shadow-lg"
          >
            <h2 id="issm-reconnect-title" className="text-base font-semibold">
              {reconnectCopy.title}
            </h2>
            <p id="issm-reconnect-body" className="mt-2 text-sm text-muted-foreground">
              {reconnectCopy.guidance}
              {retrying ? " RetryingΓÇª" : ""}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" onClick={retryReconnect} disabled={retrying}>
                {retrying ? "RetryingΓÇª" : "Retry connection"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      {!reconnectCopy && (policyWarning || legacyWarning) ? (
        <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-4">
          <div
            role="alertdialog"
            aria-labelledby="issm-idle-title"
            aria-describedby="issm-idle-body"
            className="w-full max-w-md rounded-2xl border border-border bg-card p-4 shadow-lg"
          >
            <h2 id="issm-idle-title" className="text-base font-semibold">
              {absoluteWarning
                ? "Your session will end soon"
                : "You will be signed out of this device soon"}
            </h2>
            <p id="issm-idle-body" className="mt-2 text-sm text-muted-foreground">
              {absoluteWarning
                ? `This sign-in reaches its maximum lifetime in about ${minutesLeft} ${
                    minutesLeft === 1 ? "minute" : "minutes"
                  }. You will need to sign in again. After that you return to this page when authorized.`
                : `This browser has been inactive. Sign-out happens in about ${minutesLeft} ${
                    minutesLeft === 1 ? "minute" : "minutes"
                  }. Unsaved form fields on this page may be lost unless a draft is already saved. Other devices stay signed in.`}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {absoluteWarning ? (
                <Button type="button" onClick={signInAgain}>
                  Sign in again
                </Button>
              ) : (
                <Button type="button" onClick={() => void continueIdleSession()}>
                  Continue session
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
