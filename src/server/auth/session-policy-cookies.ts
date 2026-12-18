import "server-only";

import { cookies } from "next/headers";
import { classifySessionProbeError, isTransientSessionFailure } from "@/lib/auth/session-validation";
import { AppError } from "@/lib/errors/app-error";
import {
  SESSION_ACTIVITY_COOKIE,
  SESSION_STARTED_COOKIE,
  isSessionPolicyEnabled,
} from "@/lib/auth/session-policy";
import {
  readAccessTokenClaims,
  signSessionPolicyToken,
  verifySessionPolicyToken,
} from "@/lib/auth/session-policy-token";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24;

type AuthSessionReader = {
  auth: {
    getSession: () => Promise<{
      data: {
        session: { access_token: string; user: { id: string } } | null;
      };
      error?: unknown;
    }>;
  };
};

export type AuthSessionIdentity = {
  sessionId: string;
  userId: string;
};

export type TrustedSessionPolicyStamps =
  | { kind: "ok"; startedAt: number; lastActivityAt: number; identity: AuthSessionIdentity }
  | { kind: "missing" }
  | { kind: "invalid" };

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE_SECONDS,
  };
}

function signingSecret() {
  return (
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    ""
  );
}

export async function resolveAuthSessionIdentity(
  supabase: AuthSessionReader,
): Promise<AuthSessionIdentity | null> {
  const { withBoundedRetry } = await import("@/lib/network/bounded-retry");
  let lastResult: Awaited<ReturnType<AuthSessionReader["auth"]["getSession"]>> | null = null;
  const {
    data: { session },
    error,
  } = await withBoundedRetry(
    async () => {
      const res = await supabase.auth.getSession();
      lastResult = res;
      if (res.error && isTransientSessionFailure(classifySessionProbeError(res.error))) {
        throw Object.assign(new Error("session_transient"), { code: "SESSION_TRANSIENT" });
      }
      return res;
    },
    {
      attempts: 2,
      baseDelayMs: 250,
      shouldRetry: (err: unknown) =>
        Boolean(
          err &&
            typeof err === "object" &&
            "code" in err &&
            (err as { code?: unknown }).code === "SESSION_TRANSIENT",
        ),
    },
  ).catch(() => lastResult ?? { data: { session: null }, error: new Error("session_transient") });
  if (error && isTransientSessionFailure(classifySessionProbeError(error))) {
    throw new AppError("INTERNAL_ERROR", "Authentication service temporarily unavailable. Please retry.", { cause: error });
  }
  if (!session?.access_token || !session.user?.id) return null;
  const claims = readAccessTokenClaims(session.access_token);
  const sessionId = claims.sessionId;
  const userId = claims.userId || session.user.id;
  if (!sessionId || !userId) return null;
  return { sessionId, userId };
}

/** Stamp original login time bound to this Supabase auth session. Must not be called on JWT refresh. */
export async function stampSessionPolicyStart(
  identity: AuthSessionIdentity,
  now = Date.now(),
) {
  const secret = signingSecret();
  if (!secret) {
    // Policy flag may be off in Production; still avoid writing forgeable plain timestamps.
    if (!isSessionPolicyEnabled()) return;
    throw new Error("session-policy signing secret missing");
  }
  const store = await cookies();
  const options = cookieOptions();
  const started = signSessionPolicyToken(
    { sessionId: identity.sessionId, userId: identity.userId, at: now },
    secret,
  );
  const activity = signSessionPolicyToken(
    { sessionId: identity.sessionId, userId: identity.userId, at: now },
    secret,
  );
  store.set(SESSION_STARTED_COOKIE, started, options);
  store.set(SESSION_ACTIVITY_COOKIE, activity, options);
}

/** Idle reset only. Never rewrites the absolute start cookie. */
export async function touchSessionPolicyActivity(
  identity: AuthSessionIdentity,
  now = Date.now(),
) {
  const secret = signingSecret();
  if (!secret) return;
  const store = await cookies();
  store.set(
    SESSION_ACTIVITY_COOKIE,
    signSessionPolicyToken(
      { sessionId: identity.sessionId, userId: identity.userId, at: now },
      secret,
    ),
    cookieOptions(),
  );
}

export async function clearSessionPolicyCookies() {
  const store = await cookies();
  store.delete(SESSION_STARTED_COOKIE);
  store.delete(SESSION_ACTIVITY_COOKIE);
}

/**
 * Read trusted stamps. Missing/invalid/mismatched cookies do NOT mint a new absolute start.
 * Missing activity falls back to startedAt (never extends idle).
 */
export async function readTrustedSessionPolicyStamps(
  identity: AuthSessionIdentity,
  now = Date.now(),
): Promise<TrustedSessionPolicyStamps> {
  const secret = signingSecret();
  if (!secret) return { kind: "invalid" };

  const store = await cookies();
  const started = verifySessionPolicyToken(store.get(SESSION_STARTED_COOKIE)?.value, secret);
  if (!started) {
    return store.get(SESSION_STARTED_COOKIE)?.value ? { kind: "invalid" } : { kind: "missing" };
  }
  if (started.sessionId !== identity.sessionId || started.userId !== identity.userId) {
    return { kind: "invalid" };
  }

  const activity = verifySessionPolicyToken(store.get(SESSION_ACTIVITY_COOKIE)?.value, secret);
  let lastActivityAt = started.at;
  if (
    activity &&
    activity.sessionId === identity.sessionId &&
    activity.userId === identity.userId
  ) {
    // Reject future-dated tampering; never treat missing/invalid activity as "now".
    lastActivityAt = Math.min(Math.max(activity.at, started.at), now);
  }

  return {
    kind: "ok",
    startedAt: started.at,
    lastActivityAt,
    identity,
  };
}
