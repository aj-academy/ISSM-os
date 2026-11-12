/**
 * Login identifier helpers: official email OR optional short username.
 * Username never replaces Supabase Auth email; it only resolves server-side.
 */

const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type LoginIdentifierKind = "email" | "username";

export function normalizeLoginIdentifier(raw: string): string {
  return raw.trim();
}

export function looksLikeEmail(identifier: string): boolean {
  return identifier.includes("@");
}

export function isValidUsernameShape(identifier: string): boolean {
  return USERNAME_RE.test(identifier);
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
