/**
 * Signed session-policy tokens (absolute start + idle activity).
 * Pure helpers — secret stays server-side; never import from client components.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_POLICY_TOKEN_VERSION = "v1";

export type SessionPolicyTokenPayload = {
  sessionId: string;
  userId: string;
  at: number;
};

function normalizeSecret(secret: string) {
  return String(secret ?? "").trim();
}

export function signSessionPolicyToken(
  payload: SessionPolicyTokenPayload,
  secret: string,
): string {
  const key = normalizeSecret(secret);
  if (!key) throw new Error("session-policy signing secret missing");
  const sessionId = String(payload.sessionId ?? "").trim();
  const userId = String(payload.userId ?? "").trim();
  const at = Number(payload.at);
  if (!sessionId || !userId || !Number.isFinite(at) || at <= 0) {
    throw new Error("invalid session-policy token payload");
  }
  const body = `${SESSION_POLICY_TOKEN_VERSION}.${sessionId}.${userId}.${Math.trunc(at)}`;
  const sig = createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionPolicyToken(
  raw: string | null | undefined,
  secret: string,
): SessionPolicyTokenPayload | null {
  const key = normalizeSecret(secret);
  if (!key) return null;
  const value = String(raw ?? "").trim();
  const parts = value.split(".");
  if (parts.length !== 5) return null;
  const [version, sessionId, userId, atRaw, sig] = parts;
  if (version !== SESSION_POLICY_TOKEN_VERSION) return null;
  if (!sessionId || !userId || !sig) return null;
  const at = Number(atRaw);
  if (!Number.isFinite(at) || at <= 0) return null;
  const body = `${version}.${sessionId}.${userId}.${Math.trunc(at)}`;
  const expected = createHmac("sha256", key).update(body).digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  return { sessionId, userId, at: Math.trunc(at) };
}

/** Decode JWT payload claims after Supabase has already verified the token. */
export function readAccessTokenClaims(accessToken: string | null | undefined): {
  sessionId: string | null;
  userId: string | null;
  iat: number | null;
} {
  const token = String(accessToken ?? "").trim();
  const parts = token.split(".");
  if (parts.length < 2) {
    return { sessionId: null, userId: null, iat: null };
  }
  try {
    const json = Buffer.from(parts[1]!, "base64url").toString("utf8");
    const payload = JSON.parse(json) as Record<string, unknown>;
    const sessionId =
      typeof payload.session_id === "string" && payload.session_id.trim()
        ? payload.session_id.trim()
        : null;
    const userId =
      typeof payload.sub === "string" && payload.sub.trim() ? payload.sub.trim() : null;
    const iat = typeof payload.iat === "number" && Number.isFinite(payload.iat) ? payload.iat : null;
    return { sessionId, userId, iat };
  } catch {
    return { sessionId: null, userId: null, iat: null };
  }
}
