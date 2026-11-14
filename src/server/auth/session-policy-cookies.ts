import "server-only";

import { cookies } from "next/headers";
import {
  SESSION_ACTIVITY_COOKIE,
  SESSION_STARTED_COOKIE,
  isSessionPolicyEnabled,
} from "@/lib/auth/session-policy";

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24;

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE_SECONDS,
  };
}

function parseTimestamp(raw: string | undefined) {
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

export async function readSessionPolicyTimestamps() {
  const store = await cookies();
  return {
    startedAt: parseTimestamp(store.get(SESSION_STARTED_COOKIE)?.value),
    lastActivityAt: parseTimestamp(store.get(SESSION_ACTIVITY_COOKIE)?.value),
  };
}

/** Stamp original login time. Must not be called on JWT refresh. */
export async function stampSessionPolicyStart(now = Date.now()) {
  const store = await cookies();
  const options = cookieOptions();
  store.set(SESSION_STARTED_COOKIE, String(now), options);
  store.set(SESSION_ACTIVITY_COOKIE, String(now), options);
}

/** Idle reset only. Never rewrites the absolute start cookie. */
export async function touchSessionPolicyActivity(now = Date.now()) {
  const store = await cookies();
  store.set(SESSION_ACTIVITY_COOKIE, String(now), cookieOptions());
}

export async function clearSessionPolicyCookies() {
  const store = await cookies();
  store.delete(SESSION_STARTED_COOKIE);
  store.delete(SESSION_ACTIVITY_COOKIE);
}

/**
 * When policy is enabled and an older authenticated session has no start stamp,
 * begin the absolute clock now instead of logging everyone out on first rollout.
 */
export async function ensureSessionPolicyTimestamps(now = Date.now()) {
  if (!isSessionPolicyEnabled()) return readSessionPolicyTimestamps();
  const current = await readSessionPolicyTimestamps();
  if (current.startedAt) {
    if (!current.lastActivityAt) {
      await touchSessionPolicyActivity(now);
      return { startedAt: current.startedAt, lastActivityAt: now };
    }
    return current;
  }
  await stampSessionPolicyStart(now);
  return { startedAt: now, lastActivityAt: now };
}
