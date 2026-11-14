/**
 * Approved role-aware session policy.
 *
 * Production stays OFF until NEXT_PUBLIC_ISSM_SESSION_POLICY=1 is set after
 * separate deployment approval. This is application policy, not a Supabase
 * dashboard JWT/time-box change.
 */

export const SESSION_POLICY_ENV_KEY = "NEXT_PUBLIC_ISSM_SESSION_POLICY";
export const SESSION_WARNING_MS = 5 * 60 * 1000;

export const REGULAR_MAX_LIFETIME_MS = 8 * 60 * 60 * 1000;
export const REGULAR_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const GSA_MAX_LIFETIME_MS = 3 * 60 * 60 * 1000;
export const GSA_IDLE_TIMEOUT_MS = 15 * 60 * 1000;

export const SESSION_STARTED_COOKIE = "issm_sess_started";
export const SESSION_ACTIVITY_COOKIE = "issm_sess_active";

export type SessionPolicyLimits = {
  maxLifetimeMs: number;
  idleTimeoutMs: number;
};

export type SessionDeadlineKind = "idle" | "absolute";

export type SessionPolicyEvaluation =
  | {
      kind: "active";
      limits: SessionPolicyLimits;
      absoluteExpiresAt: number;
      idleExpiresAt: number;
      earliestExpiresAt: number;
      warning: false;
    }
  | {
      kind: "warning";
      limits: SessionPolicyLimits;
      absoluteExpiresAt: number;
      idleExpiresAt: number;
      earliestExpiresAt: number;
      warning: true;
      warningKind: SessionDeadlineKind;
      remainingMs: number;
    }
  | {
      kind: "expired";
      limits: SessionPolicyLimits;
      absoluteExpiresAt: number;
      idleExpiresAt: number;
      earliestExpiresAt: number;
      reason: SessionDeadlineKind;
    };

/** Explicit opt-in only. Missing or any other value keeps enforcement disabled. */
export function isSessionPolicyEnabled(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = {
    NEXT_PUBLIC_ISSM_SESSION_POLICY: process.env.NEXT_PUBLIC_ISSM_SESSION_POLICY,
  },
) {
  return String(env.NEXT_PUBLIC_ISSM_SESSION_POLICY ?? "").trim() === "1";
}

export function sessionPolicyLimits(isGlobalSuperAdmin: boolean): SessionPolicyLimits {
  if (isGlobalSuperAdmin) {
    return {
      maxLifetimeMs: GSA_MAX_LIFETIME_MS,
      idleTimeoutMs: GSA_IDLE_TIMEOUT_MS,
    };
  }
  return {
    maxLifetimeMs: REGULAR_MAX_LIFETIME_MS,
    idleTimeoutMs: REGULAR_IDLE_TIMEOUT_MS,
  };
}

export function evaluateSessionPolicy(input: {
  startedAt: number;
  lastActivityAt: number;
  isGlobalSuperAdmin: boolean;
  now: number;
}): SessionPolicyEvaluation {
  const limits = sessionPolicyLimits(input.isGlobalSuperAdmin);
  const startedAt = Number.isFinite(input.startedAt) ? input.startedAt : input.now;
  const lastActivityAt = Number.isFinite(input.lastActivityAt) ? input.lastActivityAt : startedAt;
  const absoluteExpiresAt = startedAt + limits.maxLifetimeMs;
  const idleExpiresAt = lastActivityAt + limits.idleTimeoutMs;
  const earliestExpiresAt = Math.min(absoluteExpiresAt, idleExpiresAt);

  if (input.now >= absoluteExpiresAt) {
    return {
      kind: "expired",
      limits,
      absoluteExpiresAt,
      idleExpiresAt,
      earliestExpiresAt,
      reason: "absolute",
    };
  }
  if (input.now >= idleExpiresAt) {
    return {
      kind: "expired",
      limits,
      absoluteExpiresAt,
      idleExpiresAt,
      earliestExpiresAt,
      reason: "idle",
    };
  }

  const remainingMs = earliestExpiresAt - input.now;
  if (remainingMs <= SESSION_WARNING_MS) {
    return {
      kind: "warning",
      limits,
      absoluteExpiresAt,
      idleExpiresAt,
      earliestExpiresAt,
      warning: true,
      warningKind: idleExpiresAt <= absoluteExpiresAt ? "idle" : "absolute",
      remainingMs,
    };
  }

  return {
    kind: "active",
    limits,
    absoluteExpiresAt,
    idleExpiresAt,
    earliestExpiresAt,
    warning: false,
  };
}

/** Query keys that must never be preserved on a login return path. */
const SENSITIVE_QUERY_KEYS = new Set([
  "password",
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "code",
  "state",
  "secret",
  "apikey",
  "api_key",
  "authorization",
  "auth",
  "session",
]);

/**
 * Keep pathname plus non-sensitive query context for post-login resume.
 * Device-local: callers store this only in the current browser's login next=.
 */
export function sanitizeReturnPath(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "";
  if (raw.length > 1024) return "";

  const qIndex = raw.indexOf("?");
  const pathname = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const search = qIndex >= 0 ? raw.slice(qIndex + 1) : "";
  if (!pathname.startsWith("/") || pathname.startsWith("//")) return "";

  if (!search) return pathname;

  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const [key, paramValue] of params.entries()) {
    const normalized = key.trim().toLowerCase();
    if (SENSITIVE_QUERY_KEYS.has(normalized)) continue;
    if (normalized.includes("token") || normalized.includes("secret") || normalized.includes("password")) {
      continue;
    }
    if (paramValue.length > 200) continue;
    kept.append(key, paramValue);
  }
  const query = kept.toString();
  return query ? `${pathname}?${query}` : pathname;
}
