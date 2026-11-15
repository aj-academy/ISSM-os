/**
 * Safe login-page reason codes. Never include tokens or PII.
 */

export const AUTH_REASON_CODES = [
  "session_expired",
  "signed_out",
  "revoked",
  "network",
  "permission",
] as const;

export type AuthReasonCode = (typeof AUTH_REASON_CODES)[number];

const MESSAGES: Record<AuthReasonCode, string> = {
  session_expired:
    "Your session expired. Sign in again to return to your previous page. Recoverable drafts are restored after reauthorization when available.",
  signed_out: "You signed out successfully.",
  revoked:
    "This session is no longer valid. Sign in again. If the problem continues, contact an administrator.",
  network:
    "We could not reach the authentication service. Check your connection and try again.",
  permission: "You do not have access to that page with your current account.",
};

export function parseAuthReason(value: string | null | undefined): AuthReasonCode | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  return (AUTH_REASON_CODES as readonly string[]).includes(normalized)
    ? (normalized as AuthReasonCode)
    : null;
}

export function authReasonMessage(reason: AuthReasonCode) {
  return MESSAGES[reason];
}

export function withAuthReason(href: string, reason: AuthReasonCode) {
  const url = new URL(href, "https://issm.local");
  url.searchParams.set("reason", reason);
  return `${url.pathname}${url.search}${url.hash}`;
}
