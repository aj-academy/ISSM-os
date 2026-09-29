import { createHash, timingSafeEqual } from "node:crypto";

export const CRON_SECRET_MIN_LENGTH = 16;

function digest(value: string) {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Constant-time check of an `Authorization: Bearer <secret>` header.
 * Fails closed when the server secret is missing or too short. Digests make
 * the comparison length-independent so timing reveals nothing about the secret.
 */
export function matchesCronBearer(header: string | null | undefined, secret: string | null | undefined) {
  if (!secret || secret.length < CRON_SECRET_MIN_LENGTH) return false;
  if (typeof header !== "string" || header.length === 0 || header.length > 1024) return false;
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
