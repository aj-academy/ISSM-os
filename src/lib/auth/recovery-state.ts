/**
 * Signed password-recovery / invite-activation state tokens.
 * Pure helpers — signing secrets stay server-side; never import from client components.
 *
 * Replay protection architecture:
 * - Cross-instance durable protection relies on Supabase Auth DB:
 *   1) `verifyOtp` / `exchangeCodeForSession` atomically consumes the one-time token in DB.
 *   2) `signOut({ scope: "global" })` deletes `auth.sessions` rows in DB so `getUser()`
 *      immediately rejects the captured `access_token` across all serverless instances.
 * - `claimedNonces` below is process-local only: it prevents concurrent in-flight duplicate
 *   submissions and immediate same-instance replays, and does NOT claim global cross-instance
 *   state across separate serverless workers.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const RECOVERY_STATE_TOKEN_VERSION = "v1";
export const RECOVERY_STATE_COOKIE = "issm_pwd_recovery";
export const RECOVERY_DONE_COOKIE = "issm_pwd_reset_done";
export const RECOVERY_STATE_TTL_MS = 15 * 60 * 1000;
export const RECOVERY_DONE_TTL_SECONDS = 60;

export type RecoveryFlowKind = "recovery" | "invite";

export type RecoveryStatePayload = {
  userId: string;
  sessionId: string;
  flow: RecoveryFlowKind;
  nonce: string;
  iat: number;
  exp: number;
};

type AmrEntry = {
  method?: unknown;
  timestamp?: unknown;
};

const MAX_CLAIMED_NONCES = 5000;
const claimedNonces = new Map<string, number>();

function normalizeSecret(secret: string): string {
  return String(secret ?? "").trim();
}

function pruneClaimedNonces(now: number) {
  if (claimedNonces.size === 0) return;
  for (const [nonce, exp] of claimedNonces.entries()) {
    if (exp <= now) {
      claimedNonces.delete(nonce);
    }
  }
  while (claimedNonces.size > MAX_CLAIMED_NONCES) {
    const oldestKey = claimedNonces.keys().next().value;
    if (oldestKey === undefined) break;
    claimedNonces.delete(oldestKey);
  }
}

/**
 * Atomically claim a recovery nonce in the current Node process before calling `updateUser`.
 * Returns false if another in-flight or completed submission on this instance already claimed it.
 */
export function tryClaimRecoveryNonceLocally(
  nonce: string,
  exp: number,
  now = Date.now(),
): boolean {
  const clean = String(nonce ?? "").trim();
  if (!clean) return false;
  pruneClaimedNonces(now);
  const existing = claimedNonces.get(clean);
  if (typeof existing === "number" && existing > now) {
    return false;
  }
  claimedNonces.set(clean, Math.max(exp, now + 60_000));
  return true;
}

export function releaseLocalRecoveryNonceClaim(nonce: string): void {
  const clean = String(nonce ?? "").trim();
  if (!clean) return;
  claimedNonces.delete(clean);
}

export function isRecoveryNonceClaimedLocally(nonce: string, now = Date.now()): boolean {
  const clean = String(nonce ?? "").trim();
  if (!clean) return true;
  pruneClaimedNonces(now);
  const exp = claimedNonces.get(clean);
  return typeof exp === "number" && exp > now;
}

export function clearConsumedRecoveryNoncesForTests(): void {
  claimedNonces.clear();
}

export function generateRecoveryNonce(): string {
  return randomBytes(16).toString("base64url");
}

export function signRecoveryStateToken(
  input: {
    userId: string;
    sessionId: string;
    flow: RecoveryFlowKind;
    nonce?: string;
    now?: number;
    ttlMs?: number;
  },
  secret: string,
): string {
  const key = normalizeSecret(secret);
  if (!key) throw new Error("recovery-state signing secret missing");

  const userId = String(input.userId ?? "").trim();
  const sessionId = String(input.sessionId ?? "").trim();
  const flow: RecoveryFlowKind = input.flow === "invite" ? "invite" : "recovery";
  const nonce = String(input.nonce ?? "").trim() || generateRecoveryNonce();
  const iat = Math.trunc(input.now ?? Date.now());
  const ttlMs = Math.trunc(input.ttlMs ?? RECOVERY_STATE_TTL_MS);

  if (
    !userId ||
    !sessionId ||
    sessionId === "none" ||
    !Number.isFinite(iat) ||
    iat <= 0 ||
    !Number.isFinite(ttlMs) ||
    ttlMs <= 0
  ) {
    throw new Error("invalid recovery-state token payload");
  }

  const payload: RecoveryStatePayload = {
    userId,
    sessionId,
    flow,
    nonce,
    iat,
    exp: iat + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const body = `${RECOVERY_STATE_TOKEN_VERSION}.${encoded}`;
  const sig = createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyRecoveryStateToken(
  raw: string | null | undefined,
  secret: string,
  now = Date.now(),
): RecoveryStatePayload | null {
  const key = normalizeSecret(secret);
  if (!key) return null;

  const value = String(raw ?? "").trim();
  const parts = value.split(".");
  if (parts.length !== 3) return null;

  const [version, encoded, sig] = parts;
  if (version !== RECOVERY_STATE_TOKEN_VERSION || !encoded || !sig) return null;

  const body = `${version}.${encoded}`;
  const expectedSig = createHmac("sha256", key).update(body).digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expectedSig);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as Partial<RecoveryStatePayload>;

    const userId = typeof parsed.userId === "string" ? parsed.userId.trim() : "";
    const sessionId = typeof parsed.sessionId === "string" ? parsed.sessionId.trim() : "";
    const flow = parsed.flow;
    const nonce = typeof parsed.nonce === "string" ? parsed.nonce.trim() : "";
    const iat = typeof parsed.iat === "number" ? parsed.iat : NaN;
    const exp = typeof parsed.exp === "number" ? parsed.exp : NaN;

    if (!userId || !sessionId || sessionId === "none" || !nonce) return null;
    if (flow !== "recovery" && flow !== "invite") return null;
    if (!Number.isFinite(iat) || !Number.isFinite(exp) || iat <= 0 || exp <= iat) return null;
    // Reject expired or future-dated tokens (allow 60s clock skew).
    if (now > exp || iat > now + 60_000) return null;

    return { userId, sessionId, flow, nonce, iat: Math.trunc(iat), exp: Math.trunc(exp) };
  } catch {
    return null;
  }
}

/**
 * Decode JWT metadata after Supabase has server-verified the session via `auth.getUser()`.
 * Never use this as standalone authentication without `auth.getUser()` + HMAC cookie verification.
 */
export function readRecoverySessionMetadata(accessToken: string | null | undefined): {
  userId: string | null;
  sessionId: string | null;
  amrMethods: string[];
} {
  const token = String(accessToken ?? "").trim();
  const parts = token.split(".");
  if (parts.length < 2) {
    return { userId: null, sessionId: null, amrMethods: [] };
  }

  try {
    const json = Buffer.from(parts[1]!, "base64url").toString("utf8");
    const payload = JSON.parse(json) as {
      sub?: unknown;
      session_id?: unknown;
      amr?: unknown;
    };

    const userId =
      typeof payload.sub === "string" && payload.sub.trim() ? payload.sub.trim() : null;
    const sessionId =
      typeof payload.session_id === "string" && payload.session_id.trim()
        ? payload.session_id.trim()
        : null;

    const amrMethods: string[] = [];
    if (Array.isArray(payload.amr)) {
      for (const entry of payload.amr as AmrEntry[]) {
        if (entry && typeof entry.method === "string" && entry.method.trim()) {
          amrMethods.push(entry.method.trim().toLowerCase());
        }
      }
    }

    return { userId, sessionId, amrMethods };
  } catch {
    return { userId: null, sessionId: null, amrMethods: [] };
  }
}

/**
 * True when JWT `amr` proves a recovery/OTP/invite session without a normal password login.
 * Supabase GoTrue `verifyOtp` (recovery & invite) emits `amr: ["otp"]`; PKCE recovery may emit `recovery`.
 */
export function isVerifiedRecoveryOrInviteAmr(accessToken: string | null | undefined): boolean {
  const { amrMethods } = readRecoverySessionMetadata(accessToken);
  if (amrMethods.length === 0) return false;
  if (amrMethods.includes("password")) return false;
  return (
    amrMethods.includes("recovery") ||
    amrMethods.includes("invite") ||
    amrMethods.includes("otp")
  );
}

/**
 * True when JWT `amr` indicates a recovery/invite OTP session without a normal password login.
 * Prevents recovery/invite sessions from accessing protected application routes directly.
 */
export function isRecoveryOnlyAccessToken(accessToken: string | null | undefined): boolean {
  return isVerifiedRecoveryOrInviteAmr(accessToken);
}

/**
 * True when JWT `amr` explicitly indicates a normal password-authenticated session
 * without any recovery/invite/otp authentication method.
 */
export function isPasswordLoginOnlyAccessToken(accessToken: string | null | undefined): boolean {
  const { amrMethods } = readRecoverySessionMetadata(accessToken);
  if (amrMethods.length === 0) return false;
  return (
    amrMethods.includes("password") &&
    !amrMethods.includes("recovery") &&
    !amrMethods.includes("invite") &&
    !amrMethods.includes("otp")
  );
}
