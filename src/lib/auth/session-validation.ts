/**
 * Session validation taxonomy for policy snapshots.
 * Only definitively expired / revoked / unauthenticated states may force reauth.
 * Temporary network, timeout, and unknown failures must never clear the session.
 */

export const SESSION_VALIDATION_STATUSES = [
  "active",
  "warning",
  "expired",
  "revoked",
  "unauthenticated",
  "network",
  "timeout",
  "transient",
  "indeterminate",
  "disabled",
] as const;

export type SessionValidationStatus = (typeof SESSION_VALIDATION_STATUSES)[number];

/** Snapshot kinds consumed by the mounted SessionInactivityGuard. */
export type SessionPolicySnapshotKind =
  | "active"
  | "warning"
  | "expired"
  | "disabled"
  | "unreachable";

export type SessionPolicyFailureClass =
  | "network"
  | "timeout"
  | "transient"
  | "indeterminate";

export function requiresSessionReauth(status: SessionValidationStatus): boolean {
  return status === "expired" || status === "revoked" || status === "unauthenticated";
}

export function isTransientSessionFailure(status: SessionValidationStatus): boolean {
  return (
    status === "network" ||
    status === "timeout" ||
    status === "transient" ||
    status === "indeterminate"
  );
}

export function snapshotKindForStatus(
  status: SessionValidationStatus,
): SessionPolicySnapshotKind {
  switch (status) {
    case "active":
      return "active";
    case "warning":
      return "warning";
    case "expired":
    case "revoked":
    case "unauthenticated":
      return "expired";
    case "disabled":
      return "disabled";
    default:
      return "unreachable";
  }
}

/**
 * Classify auth/probe errors without treating every failure as logout.
 * MOCK/SYNTHETIC tests should exercise this pure helper directly.
 */
export function classifySessionProbeError(error: unknown): SessionValidationStatus {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "network";
  }

  const status = error && typeof error === "object" && "status" in error ? error.status : null;
  if (status === 504) return "timeout";
  if (status === 429 || status === 409) return "transient";
  if (typeof status === "number" && status >= 500 && status < 600) return "transient";
  if (error instanceof Error && error.name === "AuthRetryableFetchError") return "network";

  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error
        ? String((error as { message?: unknown }).message ?? "")
        : String(error ?? "");
  const haystack = `${code} ${message}`.toLowerCase();

  // Same-session refresh races (multi-tab / proxy + browser) — never force logout.
  if (
    /too many concurrent|concurrent token refresh|refresh.?token.?already.?used|already used/i.test(
      haystack,
    )
  ) {
    return "transient";
  }

  if (
    /refresh_token_not_found|session_not_found|session_expired|user_banned|token.?revoked|revoked/i.test(
      haystack,
    )
  ) {
    return "revoked";
  }

  // Genuine missing/invalid refresh without reuse-race wording.
  if (/invalid_refresh_token|invalid refresh token/i.test(haystack)) {
    return "revoked";
  }

  if (
    code.toUpperCase() === "PGRST303" ||
    /unauthenticated|auth session missing|not authenticated|jwt expired|invalid jwt|pgrst303|no.?session|sign in required/i.test(
      haystack,
    )
  ) {
    return "unauthenticated";
  }

  if (/timeout|timed out|etimedout|deadline|57014/i.test(haystack)) {
    return "timeout";
  }

  if (
    /network|fetch failed|failed to fetch|econnreset|enotfound|offline|socket|503|502|429|rate.?limit/i.test(
      haystack,
    )
  ) {
    return "network";
  }

  if (/internal_error|temporary|unavailable|overloaded|5\d\d/i.test(haystack)) {
    return "transient";
  }

  return "indeterminate";
}

export type SessionGuardDecision =
  | { action: "none" }
  | { action: "show_warning" }
  | { action: "force_reauth"; reason: "expired" | "revoked" | "unauthenticated" }
  | {
      action: "reconnect";
      failureClass: SessionPolicyFailureClass;
      /** Suggested next retry delay in ms (bounded). */
      retryDelayMs: number;
    };

export type SessionGuardDecisionInput = {
  status: SessionValidationStatus;
  /** Consecutive transient failures observed by the client. */
  consecutiveTransientFailures?: number;
  /** Max scheduled retries before holding a steady reconnect banner. */
  maxScheduledRetries?: number;
  baseRetryDelayMs?: number;
  maxRetryDelayMs?: number;
};

/**
 * Client-side decision for the authoritative SessionInactivityGuard.
 * Background policy polls must never count as user activity.
 */
export function decideSessionGuardAction(
  input: SessionGuardDecisionInput,
): SessionGuardDecision {
  const status = input.status;
  if (status === "active" || status === "disabled") {
    return { action: "none" };
  }
  if (status === "warning") {
    return { action: "show_warning" };
  }
  if (requiresSessionReauth(status)) {
    return {
      action: "force_reauth",
      reason:
        status === "revoked"
          ? "revoked"
          : status === "unauthenticated"
            ? "unauthenticated"
            : "expired",
    };
  }

  const failures = Math.max(0, input.consecutiveTransientFailures ?? 0);
  const maxRetries = Math.max(1, input.maxScheduledRetries ?? 5);
  const base = Math.max(250, input.baseRetryDelayMs ?? 1_000);
  const cap = Math.max(base, input.maxRetryDelayMs ?? 30_000);
  const cappedAttempt = Math.min(failures, maxRetries - 1);
  const retryDelayMs = Math.min(cap, base * 2 ** cappedAttempt);

  return {
    action: "reconnect",
    failureClass: (status === "network" ||
    status === "timeout" ||
    status === "transient" ||
    status === "indeterminate"
      ? status
      : "indeterminate") as SessionPolicyFailureClass,
    retryDelayMs,
  };
}

export function sessionValidationCopy(status: SessionValidationStatus): {
  title: string;
  guidance: string;
} {
  switch (status) {
    case "expired":
      return {
        title: "Your session has ended",
        guidance: "Sign in again to continue. Unsaved fields may be lost unless a draft was saved.",
      };
    case "revoked":
      return {
        title: "Sign-in is no longer valid",
        guidance: "This session was revoked. Sign in again. Other causes are not assumed.",
      };
    case "unauthenticated":
      return {
        title: "Sign-in required",
        guidance: "No active identity was found. Sign in again to continue.",
      };
    case "network":
      return {
        title: "Connection interrupted",
        guidance:
          "You were not signed out. Check your network. Unsaved form fields on this page are still here.",
      };
    case "timeout":
      return {
        title: "Session check timed out",
        guidance:
          "You were not signed out. Retrying shortly. Unsaved form fields on this page are still here.",
      };
    case "transient":
      return {
        title: "Temporary service interruption",
        guidance:
          "You were not signed out. Retrying shortly. Unsaved form fields on this page are still here.",
      };
    case "indeterminate":
      return {
        title: "CouldnΓÇÖt verify session yet",
        guidance:
          "You were not signed out. We will retry. Re-check permissions before sensitive saves.",
      };
    case "warning":
      return {
        title: "Session ending soon",
        guidance: "Continue while this sign-in is still valid, or sign in again if required.",
      };
    default:
      return {
        title: "Session active",
        guidance: "Your session remains available.",
      };
  }
}

/** Pure helper: background policy refresh is never genuine user activity. */
export function isGenuineUserActivityEvent(type: string): boolean {
  return type === "pointerdown" || type === "keydown" || type === "touchstart";
}
