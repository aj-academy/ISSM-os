"use client";

import { useSessionContinuity } from "@/components/session/session-continuity-provider";
import { Button } from "@/components/ui/button";

function formatRemaining(seconds: number | null) {
  if (seconds == null) return null;
  if (seconds <= 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * Shows a real countdown only when JWT `expires_at` is known.
 * Does not invent idle countdowns (idle policy is display-only until enforced).
 */
export function SessionExpiryBanner() {
  const {
    warningVisible,
    secondsRemaining,
    refreshing,
    online,
    idleEnforced,
    policy,
    continueSession,
    dismissWarning,
  } = useSessionContinuity();

  if (!online) {
    return (
      <div
        className="border-b border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-950"
        role="status"
      >
        Network disconnected. Unsaved drafts stay on this device until you reconnect. Writes will
        not complete offline.
      </div>
    );
  }

  if (!warningVisible) return null;

  const countdown = formatRemaining(secondsRemaining);
  const expired = secondsRemaining != null && secondsRemaining <= 0;

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--issm-brand)]/30 bg-[var(--issm-brand)]/10 px-3 py-2 text-[12px] text-[var(--issm-navy)]"
      role="alertdialog"
      aria-live="assertive"
    >
      <div className="min-w-0">
        <p className="m-0 font-semibold">
          {expired ? "Session expired" : "Session expiring soon"}
        </p>
        <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">
          {expired
            ? "Sign in again to continue. Recoverable server drafts are restored after reauthorization."
            : countdown
              ? `Access token renews or ends in ${countdown}. Continue to refresh securely.`
              : "Your authenticated session needs attention."}
          {!idleEnforced
            ? ` Proposed idle for ${policy.label}: ${Math.round(policy.proposedIdleMs / 60000)} min (not enforced yet).`
            : null}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {!expired ? (
          <Button
            type="button"
            size="sm"
            disabled={refreshing}
            onClick={() => void continueSession()}
          >
            {refreshing ? "Refreshing…" : "Continue session"}
          </Button>
        ) : (
          <Button type="button" size="sm" onClick={() => void continueSession()}>
            Sign in again
          </Button>
        )}
        {!expired ? (
          <Button type="button" size="sm" variant="outline" onClick={dismissWarning}>
            Dismiss
          </Button>
        ) : null}
      </div>
    </div>
  );
}
