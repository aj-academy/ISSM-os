/**
 * Pure edge auth-probe classification used by refreshSession / proxy.
 * Temporary Auth failures must not be reported as a verified missing session.
 */

import {
  classifySessionProbeError,
  isTransientSessionFailure,
  requiresSessionReauth,
} from "@/lib/auth/session-validation";

export type AuthProbeResult = "ok" | "missing" | "unreachable";

export type ResolveAuthProbeInput = {
  userId: string | null;
  /** Auth error from getUser, or a thrown transport error. */
  error: unknown | null;
  hasAuthCookie: boolean;
};

/**
 * Classify getUser outcome for protected-route gating.
 * - ok: verified user
 * - missing: verified absence / revoked / unauthenticated → login redirect
 * - unreachable: temporary failure or indeterminate race with cookies still present
 */
export function resolveAuthProbe(input: ResolveAuthProbeInput): AuthProbeResult {
  if (input.userId) return "ok";

  if (input.error) {
    const status = classifySessionProbeError(input.error);
    if (requiresSessionReauth(status)) {
      return "missing";
    }
    if (input.hasAuthCookie && isTransientSessionFailure(status)) {
      return "unreachable";
    }
    // Error present but no cookie evidence → treat as missing.
    return "missing";
  }

  // Successful empty getUser (null user, null error).
  // If auth cookies remain, this is often a refresh race / soft failure — not verified logout.
  if (input.hasAuthCookie) {
    return "unreachable";
  }

  return "missing";
}

/** Detect Supabase SSR auth cookie presence without reading token values. */
export function hasSupabaseAuthCookieName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes("auth-token") ||
    (lower.startsWith("sb-") && lower.includes("auth"))
  );
}

export function requestHasSupabaseAuthCookie(
  cookies: ReadonlyArray<{ name: string }>,
): boolean {
  return cookies.some((cookie) => hasSupabaseAuthCookieName(cookie.name));
}
