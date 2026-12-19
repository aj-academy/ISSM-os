/**
 * Browser cache for /api/notifications/realtime-token.
 * Supabase Realtime calls accessToken on connect and on each heartbeat.
 * Without reuse, every callback becomes a full authenticated API request.
 * The cache is per user, in memory only, and never shared across accounts.
 */

export type RealtimeTokenConfig = {
  ok?: boolean;
  realtimeUrl?: string;
  apikey?: string;
  topic?: string;
  accessToken?: string;
  userId?: string;
  institutionId?: string;
};

/** Refresh before JWT expiry so a heartbeat never sends a dead token. */
export const REALTIME_TOKEN_REFRESH_SKEW_MS = 60_000;
/** Tokens without a readable exp are reused only briefly. */
export const REALTIME_TOKEN_FALLBACK_TTL_MS = 45_000;
/** Hard stop cooldown for 401/403/404 so disabled/unauthenticated sessions never loop. */
export const REALTIME_TOKEN_HARD_FAILURE_COOLDOWN_MS = 5 * 60_000;
/** Exponential backoff for transient 5xx/network failures. */
const TRANSIENT_BACKOFF_STEPS_MS = [10_000, 30_000, 60_000] as const;

type CacheEntry = {
  key: string;
  config: RealtimeTokenConfig;
  refreshAfterMs: number;
};

type FailureBackoff = {
  key: string;
  count: number;
  retryAfterMs: number;
};

let cached: CacheEntry | null = null;
let failureBackoff: FailureBackoff | null = null;
let inflight: { key: string; promise: Promise<RealtimeTokenConfig | null> } | null = null;
/** Bumped on logout and account switch so a late response cannot refill the cache. */
let sessionEpoch = 0;

export function clearRealtimeTokenClientCache() {
  sessionEpoch += 1;
  cached = null;
  failureBackoff = null;
  inflight = null;
}

export function readJwtExpiryMs(token: string): number | null {
  const segment = token.split(".")[1];
  if (!segment) return null;
  try {
    const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
    const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
    const json =
      typeof atob === "function"
        ? atob(padded + pad)
        : Buffer.from(padded + pad, "base64").toString("utf8");
    const payload = JSON.parse(json) as { exp?: unknown };
    const exp = typeof payload.exp === "number" ? payload.exp : Number(payload.exp);
    if (!Number.isFinite(exp) || exp <= 0) return null;
    return exp * 1000;
  } catch {
    return null;
  }
}

function isUsable(config: RealtimeTokenConfig | null | undefined): config is RealtimeTokenConfig {
  return Boolean(
    config?.ok && config.realtimeUrl && config.apikey && config.topic && config.accessToken,
  );
}

export async function fetchRealtimeTokenConfig(input: {
  userId: string;
  institutionId: string;
  now?: number;
  fetcher?: typeof fetch;
}): Promise<RealtimeTokenConfig | null> {
  const key = `${input.institutionId}:${input.userId}`;
  const now = input.now ?? Date.now();
  if (cached && cached.key === key && cached.refreshAfterMs > now && isUsable(cached.config)) {
    return cached.config;
  }
  if (cached && cached.key !== key) {
    cached = null;
  }
  if (failureBackoff && failureBackoff.key === key && failureBackoff.retryAfterMs > now) {
    return null;
  }
  if (failureBackoff && failureBackoff.key !== key) {
    failureBackoff = null;
  }
  if (inflight && inflight.key === key) {
    return inflight.promise;
  }

  const recordFailure = (hardStop: boolean) => {
    if (startedEpoch !== sessionEpoch) return;
    if (hardStop) {
      failureBackoff = {
        key,
        count: TRANSIENT_BACKOFF_STEPS_MS.length,
        retryAfterMs: now + REALTIME_TOKEN_HARD_FAILURE_COOLDOWN_MS,
      };
      return;
    }
    const prevCount = failureBackoff?.key === key ? failureBackoff.count : 0;
    const step = Math.min(prevCount, TRANSIENT_BACKOFF_STEPS_MS.length - 1);
    failureBackoff = {
      key,
      count: prevCount + 1,
      retryAfterMs: now + TRANSIENT_BACKOFF_STEPS_MS[step]!,
    };
  };

  const fetcher = input.fetcher ?? fetch;
  const startedEpoch = sessionEpoch;
  const slot: { promise?: Promise<RealtimeTokenConfig | null> } = {};
  const promise = (async (): Promise<RealtimeTokenConfig | null> => {
    try {
      const res = await fetcher("/api/notifications/realtime-token", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });
      if (startedEpoch !== sessionEpoch) return null;
      if (!res.ok) {
        recordFailure(res.status === 401 || res.status === 403 || res.status === 404);
        return null;
      }
      const json = (await res.json()) as RealtimeTokenConfig;
      if (!isUsable(json) || startedEpoch !== sessionEpoch) {
        recordFailure(false);
        return null;
      }
      if (json.userId !== input.userId || json.institutionId !== input.institutionId) {
        return null;
      }
      const expMs = readJwtExpiryMs(json.accessToken!);
      const refreshAfterMs = expMs
        ? expMs - REALTIME_TOKEN_REFRESH_SKEW_MS
        : now + REALTIME_TOKEN_FALLBACK_TTL_MS;
      if (startedEpoch !== sessionEpoch) return null;
      failureBackoff = null;
      cached = { key, config: json, refreshAfterMs };
      return json;
    } catch {
      recordFailure(false);
      return null;
    } finally {
      if (inflight?.promise === slot.promise) inflight = null;
    }
  })();
  slot.promise = promise;

  inflight = { key, promise };
  return promise;
}
