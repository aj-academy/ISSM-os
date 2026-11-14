import { getPublicEnv } from "@/lib/env/public";
import type { OsModule } from "@/lib/modules/catalog";

/**
 * Absolute public origin for auth emails and redirects.
 * Prefer NEXT_PUBLIC_APP_URL. On Vercel, never fall back to localhost.
 *
 * Preview deployments must not inherit the Production hostname. When
 * VERCEL_ENV=preview, prefer the deployment host from VERCEL_URL and never
 * fall back to VERCEL_PROJECT_PRODUCTION_URL.
 */

function isLocalhostOrigin(value: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(value.trim());
}

/** True when the configured public app URL points at localhost / 127.0.0.1. */
export function isLocalhostAppUrl(value?: string | null): boolean {
  const candidate = (value ?? getPublicEnv().NEXT_PUBLIC_APP_URL ?? "").trim();
  return Boolean(candidate) && isLocalhostOrigin(candidate);
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/$/, "");
}

/**
 * Normalize a Vercel-provided host or absolute https origin into https://host.
 * Rejects empty values, credentials, non-http(s) schemes, and path/query noise
 * that would make absolute redirects unsafe.
 */
export function normalizeDeployedOrigin(raw: string | null | undefined): string | null {
  const value = String(raw ?? "").trim();
  if (!value || /\s/.test(value)) return null;

  let candidate = value;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate.replace(/^\/+/, "")}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.pathname !== "/" && parsed.pathname !== "") return null;
  if (parsed.search || parsed.hash) return null;

  const host = parsed.host.trim().toLowerCase();
  if (!host || host === "localhost" || host.startsWith("127.0.0.1")) return null;
  if (host.includes("..")) return null;

  return `https://${parsed.host}`;
}

function configuredAppOrigin(): string {
  return stripTrailingSlash((getPublicEnv().NEXT_PUBLIC_APP_URL || "").trim());
}

function productionOrigin(): string | null {
  return normalizeDeployedOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL);
}

function deploymentOrigin(): string | null {
  return normalizeDeployedOrigin(process.env.VERCEL_URL);
}

function isPreviewDeployment(): boolean {
  return process.env.VERCEL_ENV === "preview";
}

function originsMatch(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

/**
 * Resolve the public app origin for absolute links.
 * Throws on Preview when no safe deployment origin is available so invite,
 * reset, and portal links fail closed instead of pointing at Production.
 */
export function resolveAppUrl(): string {
  const configured = configuredAppOrigin();
  const production = productionOrigin();

  if (isPreviewDeployment()) {
    if (configured && !isLocalhostOrigin(configured)) {
      const configuredOrigin = normalizeDeployedOrigin(configured);
      if (
        configuredOrigin &&
        (!production || !originsMatch(configuredOrigin, production))
      ) {
        return configuredOrigin;
      }
    }

    const deployment = deploymentOrigin();
    if (deployment) {
      return deployment;
    }

    throw new Error(
      "PREVIEW_APP_URL_UNAVAILABLE: set a Preview-only NEXT_PUBLIC_APP_URL or ensure VERCEL_URL is present.",
    );
  }

  if (configured && !isLocalhostOrigin(configured)) {
    return configured;
  }

  if (production) {
    return production;
  }

  const deployment = deploymentOrigin();
  if (deployment && process.env.VERCEL === "1") {
    return deployment;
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
