import { getPublicEnv } from "@/lib/env/public";
import type { OsModule } from "@/lib/modules/catalog";

/**
 * Absolute public origin for auth emails and redirects.
 * Prefer NEXT_PUBLIC_APP_URL. On Vercel, never fall back to localhost.
 */
export function resolveAppUrl(): string {
  const configured = (getPublicEnv().NEXT_PUBLIC_APP_URL || "").trim().replace(/\/$/, "");
  const isLocal =
    !configured ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured);

  if (configured && !isLocal) {
    return configured;
  }

  const vercelProduction = (process.env.VERCEL_PROJECT_PRODUCTION_URL || "").trim();
  if (vercelProduction) {
    return `https://${vercelProduction.replace(/^https?:\/\//, "")}`;
  }

  const vercelUrl = (process.env.VERCEL_URL || "").trim();
  if (vercelUrl && process.env.VERCEL === "1") {
    return `https://${vercelUrl.replace(/^https?:\/\//, "")}`;
  }

  return configured || "http://localhost:3000";
}

/**
 * Canonical Auth invite / recovery redirect used by inviteUserByEmail and
 * resetPasswordForEmail. Lands on /auth/callback then /reset-password.
 */
export function authInviteRedirectTo(moduleCode: OsModule = "ACADEMICS") {
  return `${resolveAppUrl()}/auth/callback?next=${encodeURIComponent(`/reset-password?module=${moduleCode}`)}`;
}

/** Vendor Portal invite / recovery — lands on reset then Vendor login. */
export function authVendorInviteRedirectTo() {
  return `${resolveAppUrl()}/auth/callback?next=${encodeURIComponent("/reset-password?module=VENDOR")}`;
}
