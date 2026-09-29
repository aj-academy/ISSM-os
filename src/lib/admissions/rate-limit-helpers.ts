/**
 * Pure helpers for website API rate-limit bucketing (safe for unit tests).
 * Server RPC orchestration lives in rate-limit.ts.
 */

/** Stable opaque bucket key — avoids storing raw IPs in application logs/tables. */
export function websiteLeadRateBucketKey(institutionId: string, clientHint: string | null) {
  const hint = (clientHint ?? "unknown").slice(0, 64);
  let hash = 0;
  const raw = `${institutionId}:${hint}`;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `website:${institutionId}:${hash.toString(16)}`;
}
