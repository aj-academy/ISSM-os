"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { logoutAction } from "@/server/auth/actions";
import { Button } from "@/components/ui/button";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser-client";
import {
  ACTIVITY_STORAGE_KEY,
  INACTIVITY_LIMIT_MS,
  idlePhase,
  isIdleGuardEnabled,
  remainingIdleMs,
  type IdlePhase,
} from "@/lib/auth/inactivity-policy";

const CHECK_MS = 15_000;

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

/**
 * Signs out only this browser after 30 minutes without keyboard, pointer, or touch input.
 * Disabled unless NEXT_PUBLIC_ISSM_IDLE_GUARD=1. Other devices are left signed in.
 */
export function SessionInactivityGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [enabled] = useState(() => isIdleGuardEnabled());
  const [phase, setPhase] = useState<IdlePhase>("active");
  const [remainingMs, setRemainingMs] = useState(INACTIVITY_LIMIT_MS);

  useEffect(() => {
    if (!enabled) return;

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
            router.replace("/login");
          })
          .catch(() => {
            // Network or Auth failure must not pretend the session ended.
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

    const onStorage = (event: StorageEvent) => {
      if (event.key === ACTIVITY_STORAGE_KEY) evaluate();
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") evaluate();
    };

    evaluate();
    const timer = window.setInterval(evaluate, CHECK_MS);
    window.addEventListener("pointerdown", markActivity);
    window.addEventListener("keydown", markActivity);
    window.addEventListener("touchstart", markActivity);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", markActivity);
      window.removeEventListener("keydown", markActivity);
      window.removeEventListener("touchstart", markActivity);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, router]);

  async function continueSession() {
    try {
      const supabase = createBrowserSupabaseClient();
      const { data, error } = await supabase.auth.getSession();
      if (error || !data.session) {
        router.replace("/login");
        return;
      }
    } catch {
      // Keep the warning visible if session validity cannot be checked.
      return;
    }
    const now = Date.now();
    writeActivity(now);
    setPhase("active");
    setRemainingMs(remainingIdleMs(now, now));
  }

  if (!enabled) {
    return children;
  }

  const minutesLeft = Math.max(1, Math.ceil(remainingMs / 60_000));

  return (
    <>
      {children}
      {phase === "warning" ? (
        <div className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-4">
          <div
            role="alertdialog"
            aria-labelledby="issm-idle-title"
            aria-describedby="issm-idle-body"
            className="w-full max-w-md rounded-2xl border border-border bg-card p-4 shadow-lg"
          >
            <h2 id="issm-idle-title" className="text-base font-semibold">
              You will be signed out of this device soon
            </h2>
            <p id="issm-idle-body" className="mt-2 text-sm text-muted-foreground">
              This browser has been inactive. Sign-out happens in about {minutesLeft}{" "}
              {minutesLeft === 1 ? "minute" : "minutes"}. Unsaved form fields on this page
              may be lost. Other devices stay signed in.
            </p>
            <div className="mt-3">
              <Button type="button" onClick={() => void continueSession()}>
                Continue session
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
