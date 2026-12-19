/**
 * Read local access-token claims from Supabase SSR auth cookies without
 * contacting Auth. Used by the edge proxy to skip unnecessary getUser/refresh
 * round-trips while the access token is still comfortably valid.
 */

import { hasSupabaseAuthCookieName } from "@/lib/auth/proxy-auth-probe";

export type AccessTokenClaims = {
  sub: string;
  /** Unix seconds. */
  exp: number;
  /** Milliseconds until expiry (can be negative). */
  ttlMs: number;
};

const BASE64_PREFIX = "base64-";
/** Skip Auth getUser when the access token has at least this much life left. */
export const ACCESS_TOKEN_REFRESH_SKEW_MS = 90_000;

function decodeBase64Url(value: string): string | null {
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
    return Buffer.from(normalized + pad, "base64").toString("utf8");
  } catch {
    return null;
  }
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length < 2) return null;
  const json = decodeBase64Url(parts[1]!);
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function joinAuthCookieValue(cookies: ReadonlyArray<{ name: string; value: string }>): string | null {
  const authCookies = cookies.filter((cookie) => hasSupabaseAuthCookieName(cookie.name));
  if (authCookies.length === 0) return null;

  // Prefer chunked base name (sb-…-auth-token / .0 / .1 …) over stray variants.
  const byBase = new Map<string, Array<{ index: number; value: string }>>();
  for (const cookie of authCookies) {
    const match = /^(.*?)(?:\.(\d+))?$/.exec(cookie.name);
    if (!match) continue;
    const base = match[1]!;
    const index = match[2] ? Number(match[2]) : -1;
    const list = byBase.get(base) ?? [];
    list.push({ index, value: cookie.value });
    byBase.set(base, list);
  }

  let best: string | null = null;
  for (const chunks of byBase.values()) {
    chunks.sort((a, b) => a.index - b.index);
    const joined = chunks.map((chunk) => chunk.value).join("");
    if (!best || joined.length > best.length) best = joined;
  }
  return best;
}

function parseSessionPayload(raw: string): Record<string, unknown> | null {
  let text = raw;
  if (text.startsWith(BASE64_PREFIX)) {
    const decoded = decodeBase64Url(text.slice(BASE64_PREFIX.length));
    if (!decoded) return null;
    text = decoded;
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Best-effort local claims from auth cookies. Returns null when cookies are
 * missing, malformed, or the access token has no usable sub/exp.
 */
export function readAccessTokenClaimsFromCookies(
  cookies: ReadonlyArray<{ name: string; value: string }>,
  nowMs: number = Date.now(),
): AccessTokenClaims | null {
  const raw = joinAuthCookieValue(cookies);
  if (!raw) return null;
  const session = parseSessionPayload(raw);
  if (!session) return null;

  const accessToken =
    typeof session.access_token === "string" ? session.access_token : null;
  if (!accessToken) return null;

  const payload = decodeJwtPayload(accessToken);
  if (!payload) return null;

  const sub = typeof payload.sub === "string" ? payload.sub : null;
  const expClaim = typeof payload.exp === "number" ? payload.exp : null;
  const expiresAt =
    typeof session.expires_at === "number" ? session.expires_at : expClaim;
  if (!sub || typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) {
    return null;
  }

  const exp = Math.floor(expiresAt);
  return { sub, exp, ttlMs: exp * 1000 - nowMs };
}

/** True when the access token is still valid beyond the refresh skew window. */
export function accessTokenStillFresh(
  claims: AccessTokenClaims | null,
  skewMs: number = ACCESS_TOKEN_REFRESH_SKEW_MS,
): boolean {
  return Boolean(claims && claims.ttlMs > skewMs);
}

/**
 * Compare two cookie values that may hold sessions. Returns true when `next`
 * is not older than `current` (safe to apply). Missing/unparseable next is
 * treated as unsafe when current is parseable.
 */
export function isSessionCookieWriteFresher(
  currentValue: string | undefined,
  nextValue: string,
  nowMs: number = Date.now(),
): boolean {
  const current = currentValue
    ? readAccessTokenClaimsFromCookies([{ name: "sb-auth-token", value: currentValue }], nowMs)
    : null;
  const next = readAccessTokenClaimsFromCookies(
    [{ name: "sb-auth-token", value: nextValue }],
    nowMs,
  );
  if (!next) return !current;
  if (!current) return true;
  return next.exp >= current.exp;
}
