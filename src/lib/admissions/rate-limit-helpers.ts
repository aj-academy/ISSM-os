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

/** Opaque Collegedunia partner lead API bucket (institution + coarse client hint). */
export function collegeduniaLeadRateBucketKey(institutionId: string, clientHint: string | null) {
  const hint = (clientHint ?? "unknown").slice(0, 64);
  let hash = 0;
  const raw = `${institutionId}:${hint}`;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `collegedunia:${institutionId}:${hash.toString(16)}`;
}

/** Opaque Shiksha partner lead API bucket (institution + coarse client hint). */
export function shikshaLeadRateBucketKey(institutionId: string, clientHint: string | null) {
  const hint = (clientHint ?? "unknown").slice(0, 64);
  let hash = 0;
  const raw = `${institutionId}:${hint}`;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `shiksha:${institutionId}:${hash.toString(16)}`;
}

/** Public application/enquiry form bucket (per form slug + coarse client hint). */
export function publicFormRateBucketKey(slug: string, clientHint: string | null) {
  const normalizedSlug = slug.trim().toLowerCase().slice(0, 64);
  const hint = (clientHint ?? "unknown").slice(0, 64);
  let hash = 0;
  const raw = `${normalizedSlug}:${hint}`;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `form:${normalizedSlug}:${hash.toString(16)}`;
}

/** Public form submissions per client per form (uploads are heavier than lead posts). */
export const PUBLIC_FORM_RATE_LIMIT = 10;
export const PUBLIC_FORM_RATE_WINDOW_SECONDS = 60;
