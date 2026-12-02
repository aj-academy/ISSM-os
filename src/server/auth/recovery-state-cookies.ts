import "server-only";

/**
 * Server-only recovery-state cookie management.
 * Relies on `next/headers` and server signing secrets; never import from Client Components.
 */

import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import {
  isPasswordLoginOnlyAccessToken,
  isRecoveryNonceClaimedLocally,
  isRecoveryOnlyAccessToken,
  isVerifiedRecoveryOrInviteAmr,
  readRecoverySessionMetadata,
  RECOVERY_DONE_COOKIE,
  RECOVERY_DONE_TTL_SECONDS,
  RECOVERY_STATE_COOKIE,
  RECOVERY_STATE_TTL_MS,
  releaseLocalRecoveryNonceClaim,
  signRecoveryStateToken,
  tryClaimRecoveryNonceLocally,
  verifyRecoveryStateToken,
  type RecoveryFlowKind,
  type RecoveryStatePayload,
} from "@/lib/auth/recovery-state";
import {
  SESSION_ACTIVITY_COOKIE,
  SESSION_STARTED_COOKIE,
} from "@/lib/auth/session-policy";

type RecoveryAuthClient = {
  auth: {
    getUser: () => PromiseLike<{
      data: { user: { id: string; email?: string | null } | null };
      error?: unknown;
    }>;
    getSession: () => PromiseLike<{
      data: {
        session: { access_token: string; user: { id: string } } | null;
      };
    }>;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from?: (table: any) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rpc?: (fn: any) => PromiseLike<{ data: unknown; error: unknown }>;
};

export type ActiveRecoveryVerification =
  | {
      ok: true;
      userId: string;
      sessionId: string;
      accessToken: string;
      payload: RecoveryStatePayload;
    }
  | {
      ok: false;
      reason:
        | "UNAUTHENTICATED"
        | "MISSING_RECOVERY_STATE"
        | "INVALID_RECOVERY_STATE"
        | "MISSING_ACCESS_TOKEN"
        | "MISSING_SESSION_ID"
        | "SESSION_MISMATCH"
        | "PASSWORD_LOGIN_SESSION"
        | "UNEXPECTED_AMR"
        | "REPLAYED"
        | "ACCOUNT_DISABLED"
        | "ACCOUNT_STATUS_UNAVAILABLE";
    };

function signingSecret(): string {
  return (
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    ""
  );
}

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

function allowUnconfiguredSigningInTest(): boolean {
  return process.env.NODE_ENV === "test" && process.env.VERCEL !== "1";
}

export function issueRecoveryStateOnResponse(
  response: NextResponse,
  input: {
    userId: string;
    accessToken?: string | null;
    flow: RecoveryFlowKind;
  },
): boolean {
  const secret = signingSecret();
  if (!secret) {
    if (allowUnconfiguredSigningInTest()) {
      return false;
    }
    throw new Error("recovery-state signing secret missing");
  }

  if (!input.accessToken) {
    throw new Error("recovery-state access token missing");
  }

  const meta = readRecoverySessionMetadata(input.accessToken);
  if (meta.userId && meta.userId !== input.userId) {
    throw new Error("recovery-state user mismatch");
  }
  if (!meta.sessionId || meta.sessionId === "none") {
    throw new Error("recovery-state session_id missing");
  }
  if (!isVerifiedRecoveryOrInviteAmr(input.accessToken)) {
    throw new Error("recovery-state amr invalid");
  }

  const token = signRecoveryStateToken(
    {
      userId: input.userId,
      sessionId: meta.sessionId,
      flow: input.flow,
    },
    secret,
  );

  response.cookies.set(
    RECOVERY_STATE_COOKIE,
    token,
    cookieOptions(Math.floor(RECOVERY_STATE_TTL_MS / 1000)),
  );
  // Wipe stale policy / reset-done cookies from any prior session on this browser.
  response.cookies.delete(RECOVERY_DONE_COOKIE);
  response.cookies.delete(SESSION_STARTED_COOKIE);
  response.cookies.delete(SESSION_ACTIVITY_COOKIE);
  return true;
}

export function clearRecoveryStateOnResponse(response: NextResponse): void {
  response.cookies.delete(RECOVERY_STATE_COOKIE);
}

export async function clearRecoveryCookies(): Promise<void> {
  const store = await cookies();
  store.delete(RECOVERY_STATE_COOKIE);
}

export async function markRecoveryResetDoneCookie(): Promise<void> {
  const store = await cookies();
  store.set(RECOVERY_DONE_COOKIE, "1", cookieOptions(RECOVERY_DONE_TTL_SECONDS));
}

export async function clearRecoveryResetDoneCookie(): Promise<void> {
  const store = await cookies();
  store.delete(RECOVERY_DONE_COOKIE);
}

export async function hasRecoveryResetDoneCookie(): Promise<boolean> {
  const store = await cookies();
  return store.get(RECOVERY_DONE_COOKIE)?.value === "1";
}

export function claimRecoveryNonceLocally(payload: RecoveryStatePayload): boolean {
  return tryClaimRecoveryNonceLocally(payload.nonce, payload.exp);
}

export function releaseRecoveryNonceClaim(payload: RecoveryStatePayload): void {
  releaseLocalRecoveryNonceClaim(payload.nonce);
}

/**
 * Verifies fail-closed that the caller holds BOTH:
 * 1) A server-verified Supabase user (`auth.getUser()`) and live session (`access_token`)
 *    carrying a verified recovery/invite/otp `amr` claim and a real `session_id`; AND
 * 2) A matching, unexpired, locally-unclaimed HMAC-signed `issm_pwd_recovery` cookie bound
 *    to that exact `userId` and `sessionId`, plus an active account status check.
 */
export async function verifyActiveRecoverySession(
  supabase: RecoveryAuthClient,
): Promise<ActiveRecoveryVerification> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user?.id) {
    return { ok: false, reason: "UNAUTHENTICATED" };
  }

  const secret = signingSecret();
  if (!secret) {
    return { ok: false, reason: "INVALID_RECOVERY_STATE" };
  }

  const store = await cookies();
  const rawToken = store.get(RECOVERY_STATE_COOKIE)?.value;
  if (!rawToken) {
    return { ok: false, reason: "MISSING_RECOVERY_STATE" };
  }

  const payload = verifyRecoveryStateToken(rawToken, secret);
  if (!payload) {
    return { ok: false, reason: "INVALID_RECOVERY_STATE" };
  }

  if (isRecoveryNonceClaimedLocally(payload.nonce)) {
    return { ok: false, reason: "REPLAYED" };
  }

  if (payload.userId !== user.id) {
    return { ok: false, reason: "SESSION_MISMATCH" };
  }

  if (typeof supabase.auth.getSession !== "function") {
    return { ok: false, reason: "MISSING_ACCESS_TOKEN" };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const accessToken = session?.access_token ?? null;
  if (!accessToken) {
    return { ok: false, reason: "MISSING_ACCESS_TOKEN" };
  }
  if (session?.user?.id && session.user.id !== user.id) {
    return { ok: false, reason: "SESSION_MISMATCH" };
  }

  if (isPasswordLoginOnlyAccessToken(accessToken)) {
    return { ok: false, reason: "PASSWORD_LOGIN_SESSION" };
  }
  if (!isVerifiedRecoveryOrInviteAmr(accessToken)) {
    return { ok: false, reason: "UNEXPECTED_AMR" };
  }

  const meta = readRecoverySessionMetadata(accessToken);
  if (meta.userId && meta.userId !== user.id) {
    return { ok: false, reason: "SESSION_MISMATCH" };
  }
  if (!meta.sessionId || meta.sessionId === "none") {
    return { ok: false, reason: "MISSING_SESSION_ID" };
  }
  if (payload.sessionId !== meta.sessionId) {
    return { ok: false, reason: "SESSION_MISMATCH" };
  }

  // Enforce inactive / suspended account restrictions fail-closed.
  if (typeof supabase.from !== "function") {
    return { ok: false, reason: "ACCOUNT_STATUS_UNAVAILABLE" };
  }

  const { data: appUser, error: userError } = await supabase
    .from("users")
    .select("status")
    .eq("id", user.id)
    .maybeSingle();

  if (userError) {
    return { ok: false, reason: "ACCOUNT_STATUS_UNAVAILABLE" };
  }

  if (appUser) {
    if (String(appUser.status ?? "").toUpperCase() !== "ACTIVE") {
      return { ok: false, reason: "ACCOUNT_DISABLED" };
    }
  } else if (typeof supabase.rpc === "function") {
    const { data: institutionId, error: rpcError } = await supabase.rpc(
      "current_app_user_institution_id",
    );
    if (rpcError) {
      return { ok: false, reason: "ACCOUNT_STATUS_UNAVAILABLE" };
    }
    if (institutionId) {
      return { ok: false, reason: "ACCOUNT_DISABLED" };
    }
  }

  return {
    ok: true,
    userId: user.id,
    sessionId: meta.sessionId,
    accessToken,
    payload,
  };
}

/**
 * Used by requireAuthenticatedUser() to ensure a temporary recovery session
 * cannot enter protected dashboards even when session-policy timers are OFF.
 */
export async function isActiveSessionRecoveryOnly(
  supabase: {
    auth: {
      getSession?: () => Promise<{
        data: { session: { access_token: string; user: { id: string } } | null };
      }>;
    };
  },
  authUserId: string,
): Promise<boolean> {
  let accessToken: string | null = null;
  let jwtSessionId: string | null = null;

  if (typeof supabase.auth.getSession === "function") {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      accessToken = session?.access_token ?? null;
      if (accessToken && isRecoveryOnlyAccessToken(accessToken)) {
        return true;
      }
      if (accessToken) {
        jwtSessionId = readRecoverySessionMetadata(accessToken).sessionId;
      }
    } catch {
      // Fall through to cookie check.
    }
  }

  const secret = signingSecret();
  if (!secret) return false;

  try {
    const store = await cookies();
    const rawToken = store.get(RECOVERY_STATE_COOKIE)?.value;
    if (!rawToken) return false;
    const payload = verifyRecoveryStateToken(rawToken, secret);
    if (!payload) return false;
    if (payload.userId !== authUserId) return false;
    if (!jwtSessionId || payload.sessionId !== jwtSessionId) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
