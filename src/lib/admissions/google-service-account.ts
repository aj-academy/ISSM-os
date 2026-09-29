/**
 * Google service-account OAuth (JWT bearer grant, RS256 via Node crypto).
 * Pure helpers; the private key is supplied by server-only callers from the
 * encrypted integration secrets and is never logged or returned.
 */

import { createSign } from "node:crypto";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_SHEETS_READONLY_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";

export type GoogleServiceAccount = { client_email: string; private_key: string };

export function parseGoogleServiceAccount(raw: string | null | undefined): GoogleServiceAccount | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const email = typeof parsed.client_email === "string" ? parsed.client_email.trim() : "";
    const key = typeof parsed.private_key === "string" ? parsed.private_key : "";
    if (!email || !key.includes("PRIVATE KEY")) return null;
    return { client_email: email, private_key: key };
  } catch {
    return null;
  }
}

function base64Url(input: Buffer | string) {
  return Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function buildGoogleServiceAccountAssertion(
  account: GoogleServiceAccount,
  options: { scope?: string; nowSeconds?: number } = {},
) {
  const iat = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({
      iss: account.client_email,
      scope: options.scope ?? GOOGLE_SHEETS_READONLY_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat,
      exp: iat + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  signer.end();
  return `${header}.${claims}.${base64Url(signer.sign(account.private_key))}`;
}
