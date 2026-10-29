import {
  ISSM_EMAIL_LOGO_PUBLIC_PATH,
} from "@/lib/email/institution-branding";
import { resolveAppUrl } from "@/lib/env/app-url";

/**
 * Absolute HTTPS URL for the email logo.
 * Uses NEXT_PUBLIC_APP_URL / Vercel production host — never localhost in deployed envs.
 */
export function resolveInstitutionEmailLogoUrl(appUrl: string = resolveAppUrl()): string {
  const origin = appUrl.replace(/\/$/, "");
  return `${origin}${ISSM_EMAIL_LOGO_PUBLIC_PATH}`;
}

export function resolveInstitutionLoginUrl(
  loginPath: string,
  appUrl: string = resolveAppUrl(),
): string {
  const origin = appUrl.replace(/\/$/, "");
  const path = loginPath.startsWith("/") ? loginPath : `/${loginPath}`;
  return `${origin}${path}`;
}

/**
 * Optional support contact from env only — never invent addresses.
 * Prefer INSTITUTION_SUPPORT_EMAIL, then SUPPORT_EMAIL when present.
 */
export function resolveConfiguredSupportEmail(): string | null {
  const candidates = [
    process.env.INSTITUTION_SUPPORT_EMAIL,
    process.env.SUPPORT_EMAIL,
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL,
  ];
  for (const raw of candidates) {
    const value = String(raw ?? "")
      .trim()
      .toLowerCase();
    if (value.includes("@") && value.length < 254) return value;
  }
  return null;
}
