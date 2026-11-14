"use client";

import { useEffect, useState, type ReactNode } from "react";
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
import { loginHrefWithReturn, safeReturnPath } from "@/lib/modules/paths";

const CHECK_MS = 15_000;
const ACTIVITY_TOUCH_MS = 60_000;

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

function resumeHref(pathname: string) {
  const search = typeof window !== "undefined" ? window.location.search : "";
  return loginHrefWithReturn(safeReturnPath(`${pathname}${search}`));
}

/**
 * Session warnings and device-local idle handling.
 * Full absolute+idle policy runs only when NEXT_PUBLIC_ISSM_SESSION_POLICY=1.
 * Legacy idle-only mode remains behind NEXT_PUBLIC_ISSM_IDLE_GUARD=1.
 */
export function SessionInactivityGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const [policyEnabled] = useState(() => isSessionPolicyEnabled());
  const [legacyIdleEnabled] = useState(() => !policyEnabled && isIdleGuardEnabled());
  const [phase, setPhase] = useState<IdlePhase>("active");
  const [remainingMs, setRemainingMs] = useState(INACTIVITY_LIMIT_MS);
  const [snapshot, setSnapshot] = useState<SessionPolicySnapshot | null>(null);

  useEffect(() => {
    if (!policyEnabled) return;

    let stopped = false;
    let lastTouch = 0;

    const refresh = async () => {
      if (stopped) return;
      const next = await getSessionPolicySnapshotAction();
      if (stopped) return;
      setSnapshot(next);
      if (next.kind === "expired" || !next.ok) {
        stopped = true;
        void logoutAction()
          .catch(() => undefined)
          .finally(() => {
            router.replace(resumeHref(pathname));
          });
      }
    };

    const markActivity = () => {
      const now = Date.now();
      if (now - lastTouch < ACTIVITY_TOUCH_MS) return;
      lastTouch = now;
      void touchSessionActivityAction().then((result) => {
        if (!result.ok) {
          void refresh();
        }
      });
    };

    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, CHECK_MS);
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
        void logoutAction()
          .then(() => {
            router.replace(resumeHref(pathname));
          })
          .catch(() => {
            stopped = false;
            setPhase("warning");
          });
      }
    };

    const markActivity = () => {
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
      if (!result.ok) {
        router.replace(resumeHref(pathname));
        return;
      }
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              kind: "active",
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
    }
  }

  function signInAgain() {
    void logoutAction()
      .catch(() => undefined)
      .finally(() => {
        router.replace(resumeHref(pathname));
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

  return (
    <>
      {children}
      {policyWarning || legacyWarning ? (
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
