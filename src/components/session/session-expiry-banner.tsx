"use client";

import { useSessionContinuity } from "@/components/session/session-continuity-provider";
import { Button } from "@/components/ui/button";
import { sessionPhaseCopy } from "@/lib/session/phases";

function formatRemaining(seconds: number | null) {
  if (seconds == null) return null;
  if (seconds <= 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * Access-token countdown ≠ forced logout.
 * Only REFRESH_FAILED requires sign-in again.
 */
export function SessionExpiryBanner() {
  const {
    phase,
    warningVisible,
    secondsRemaining,
    refreshing,
    idleEnforced,
    policy,
    continueSession,
    dismissWarning,
  } = useSessionContinuity();

  if (!warningVisible && phase !== "REFRESH_FAILED" && phase !== "OFFLINE") {
    return null;
  }

  if (phase === "OK" || phase === "SIGNED_OUT") return null;

  const copy = sessionPhaseCopy(phase);
  const countdown = formatRemaining(secondsRemaining);
  const needsSignIn = phase === "REFRESH_FAILED";
  const isTokenRenewal = phase === "ACCESS_TOKEN_EXPIRING" || phase === "REFRESHING";

  return (
    <div
      className={
        needsSignIn || phase === "OFFLINE"
          ? "flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-950"
          : "flex flex-wrap items-center justify-between gap-2 border-b border-[var(--issm-brand)]/30 bg-[var(--issm-brand)]/10 px-3 py-2 text-[12px] text-[var(--issm-navy)]"
      }
      role={needsSignIn ? "alertdialog" : "status"}
      aria-live={needsSignIn ? "assertive" : "polite"}
    >
      <div className="min-w-0">
        <p className="m-0 font-semibold">{copy.title}</p>
        <p className="m-0 mt-0.5 text-[11px] opacity-90">
          {copy.body}
          {isTokenRenewal && countdown ? ` Access token clock: ${countdown}.` : null}
          {!idleEnforced && isTokenRenewal
            ? ` Proposed idle for ${policy.label}: ${Math.round(policy.proposedIdleMs / 60000)} min (display only; not enforced).`
            : null}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {needsSignIn ? (
          <Button type="button" size="sm" onClick={() => void continueSession()}>
            Sign in again
          </Button>
        ) : phase === "OFFLINE" ? null : (
          <>
            <Button
              type="button"
              size="sm"
              disabled={refreshing}
              onClick={() => void continueSession()}
            >
              {refreshing ? "Refreshing…" : "Continue session"}
            </Button>
            {phase === "ACCESS_TOKEN_EXPIRING" ? (
              <Button type="button" size="sm" variant="outline" onClick={dismissWarning}>
                Dismiss
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
