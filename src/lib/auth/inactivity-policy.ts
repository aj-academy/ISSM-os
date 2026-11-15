/**
 * Local inactivity policy. Not a Production Auth dashboard setting.
 *
 * Production stays OFF until the owner opts in with
 * NEXT_PUBLIC_ISSM_IDLE_GUARD=1 after approving the 30-minute policy.
 */

export const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;
export const INACTIVITY_WARNING_MS = 5 * 60 * 1000;
export const ACTIVITY_STORAGE_KEY = "issm.session.activityAt";
export const IDLE_GUARD_ENV_KEY = "NEXT_PUBLIC_ISSM_IDLE_GUARD";

export type IdlePhase = "active" | "warning" | "expired";

/** Explicit opt-in only. Missing or any other value keeps the guard disabled. */
export function isIdleGuardEnabled(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = {
    // Static access so Next can inline the public flag at build time.
    NEXT_PUBLIC_ISSM_IDLE_GUARD: process.env.NEXT_PUBLIC_ISSM_IDLE_GUARD,
  },
) {
  return String(env.NEXT_PUBLIC_ISSM_IDLE_GUARD ?? "").trim() === "1";
}

export function idlePhase(lastActivityAt: number, now: number): IdlePhase {
  const idle = now - lastActivityAt;
  if (!Number.isFinite(idle) || idle < 0) return "active";
  if (idle >= INACTIVITY_LIMIT_MS) return "expired";
  if (idle >= INACTIVITY_LIMIT_MS - INACTIVITY_WARNING_MS) return "warning";
  return "active";
}

export function remainingIdleMs(lastActivityAt: number, now: number) {
  const idle = now - lastActivityAt;
  if (!Number.isFinite(idle)) return INACTIVITY_LIMIT_MS;
  return Math.max(0, INACTIVITY_LIMIT_MS - idle);
}

/** Background refresh and focus changes are not user activity. */
export function isUserActivityEvent(type: string) {
  return type === "pointerdown" || type === "keydown" || type === "touchstart";
}
