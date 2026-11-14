/** Local inactivity policy. Not a Production Auth setting. */

export const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;
export const INACTIVITY_WARNING_MS = 5 * 60 * 1000;
export const ACTIVITY_STORAGE_KEY = "issm.session.activityAt";

export type IdlePhase = "active" | "warning" | "expired";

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
