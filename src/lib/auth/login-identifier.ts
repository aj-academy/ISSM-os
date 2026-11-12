/**
 * Login identifier helpers: official email OR optional short username.
 * Username never replaces Supabase Auth email; it only resolves server-side.
 */

const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Reserved short identifiers that must never be assignable or accepted at login. */
const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "root",
  "system",
  "support",
  "security",
  "superadmin",
  "super_admin",
  "globaladmin",
  "global_admin",
  "gsa",
  "sa",
  "null",
  "undefined",
  "api",
  "auth",
  "login",
  "logout",
  "help",
  "owner",
]);

export type LoginIdentifierKind = "email" | "username";

export function normalizeLoginIdentifier(raw: string): string {
  return raw.trim();
}

export function looksLikeEmail(identifier: string): boolean {
  return identifier.includes("@");
}

export function isReservedUsername(identifier: string): boolean {
  return RESERVED_USERNAMES.has(identifier.trim().toLowerCase());
}

export function isValidUsernameShape(identifier: string): boolean {
  return USERNAME_RE.test(identifier) && !isReservedUsername(identifier);
}

export function isValidEmailShape(identifier: string): boolean {
  return EMAIL_RE.test(identifier);
}

export function classifyLoginIdentifier(
  raw: string,
): { ok: true; kind: LoginIdentifierKind; value: string } | { ok: false } {
  const value = normalizeLoginIdentifier(raw);
  if (!value) return { ok: false };
  if (looksLikeEmail(value)) {
    const email = value.toLowerCase();
    if (!isValidEmailShape(email)) return { ok: false };
    return { ok: true, kind: "email", value: email };
  }
  if (!isValidUsernameShape(value)) return { ok: false };
  return { ok: true, kind: "username", value: value.toLowerCase() };
}
