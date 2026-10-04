/**
 * Pure helpers for the student document upload portal bearer token.
 * Only the SHA-256 hash is ever stored; the raw token lives in the emailed
 * link. Node-only (node:crypto): do not import from client components.
 */
import { createHash, randomBytes } from "node:crypto";

export const DOCUMENT_UPLOAD_TOKEN_MIN_LENGTH = 20;
export const DOCUMENT_UPLOAD_TOKEN_MAX_LENGTH = 200;
export const DOCUMENT_UPLOAD_DEFAULT_EXPIRY_HOURS = 14 * 24;
export const DOCUMENT_UPLOAD_MAX_EXPIRY_HOURS = 30 * 24;
export const DOCUMENT_UPLOAD_MIN_EXPIRY_HOURS = 1;

export function hashDocumentUploadToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function mintDocumentUploadRawToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Returns the trimmed token when its shape is plausible, otherwise null. */
export function normalizeDocumentUploadToken(rawToken: unknown): string | null {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (
    token.length < DOCUMENT_UPLOAD_TOKEN_MIN_LENGTH ||
    token.length > DOCUMENT_UPLOAD_TOKEN_MAX_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(token)
  ) {
    return null;
  }
  return token;
}

export function clampDocumentUploadExpiryHours(hours: number | null | undefined): number {
  if (typeof hours !== "number" || !Number.isFinite(hours)) {
    return DOCUMENT_UPLOAD_DEFAULT_EXPIRY_HOURS;
  }
  return Math.min(
    DOCUMENT_UPLOAD_MAX_EXPIRY_HOURS,
    Math.max(DOCUMENT_UPLOAD_MIN_EXPIRY_HOURS, Math.floor(hours)),
  );
}

export function buildDocumentsPortalUrl(appUrl: string, rawToken: string): string {
  return `${appUrl.replace(/\/$/, "")}/documents/${rawToken}`;
}

export function documentUploadExpiresAt(hours: number | null | undefined, now = Date.now()): string {
  return new Date(now + clampDocumentUploadExpiryHours(hours) * 3_600_000).toISOString();
}
