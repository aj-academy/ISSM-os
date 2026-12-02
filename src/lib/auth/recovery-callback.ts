import { parseOsModule } from "@/lib/modules/catalog";
import { MODULE_LOGIN } from "@/lib/modules/paths";

export function resolveSafeRequestOrigin(request: {
  headers: Headers;
  nextUrl: { origin: string; hostname: string; protocol: string };
}): string {
  const rawHost =
    request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const host = rawHost.split(",")[0]?.trim() ?? "";
  if (!host || /[\s/\\@?#]/.test(host)) {
    return request.nextUrl.origin;
  }

  const rawProto = request.headers.get("x-forwarded-proto") || "";
  const protoFirst = rawProto.split(",")[0]?.trim().toLowerCase();
  const proto =
    protoFirst === "http" || protoFirst === "https"
      ? protoFirst
      : request.nextUrl.protocol.replace(/:$/, "") || "https";

  try {
    const candidate = new URL(`${proto}://${host}`);
    const hostname = candidate.hostname.toLowerCase();
    const requestHostname = request.nextUrl.hostname.toLowerCase();
    const isLocalLoopback =
      (hostname === "localhost" || hostname === "127.0.0.1") &&
      (requestHostname === "localhost" || requestHostname === "127.0.0.1");
    const isAllowedDeployed =
      hostname === requestHostname ||
      hostname === "one.issm.in" ||
      hostname === "issm-os.vercel.app" ||
      hostname.endsWith(".vercel.app");

    if (isLocalLoopback || isAllowedDeployed) {
      return candidate.origin;
    }
  } catch {
    // Fall through to request.nextUrl.origin.
  }

  return request.nextUrl.origin;
}

/**
 * Recovery / invite callback helpers.
 * When Auth verification fails, never dump the user on /reset-password without a
 * recovery session. Route them back to the module-aware forgot-password page.
 * Do not trust module query params for authorization — only for UX routing.
 */

const DEFAULT_RESET_NEXT = "/reset-password";

export function resolveResetModuleNavigation(rawModule: string | null | undefined): {
  moduleParam: string;
  signInHref: string;
  forgotHref: string;
} {
  const normalized = String(rawModule ?? "").trim().toUpperCase();
  if (normalized === "VENDOR") {
    return {
      moduleParam: "VENDOR",
      signInHref: "/vendor/login",
      forgotHref: "/vendor/forgot-password",
    };
  }
  if (normalized === "GLOBAL") {
    return {
      moduleParam: "GLOBAL",
      signInHref: "/super-admin/login",
      forgotHref: "/forgot-password?module=GLOBAL",
    };
  }
  if (normalized === "SMART") {
    return {
      moduleParam: "SMART",
      signInHref: "/login",
      forgotHref: "/forgot-password?module=SMART",
    };
  }
  const osModule = parseOsModule(normalized);
  if (osModule) {
    return {
      moduleParam: osModule,
      signInHref: MODULE_LOGIN[osModule],
      forgotHref: `/forgot-password?module=${encodeURIComponent(osModule)}`,
    };
  }
  return {
    moduleParam: "",
    signInHref: "/login",
    forgotHref: "/forgot-password",
  };
}

export function recoveryFailurePath(next: string): string {
  try {
    const parsed = new URL(next, "http://local.invalid");
    if (parsed.pathname === "/reset-password") {
      const moduleParam = (parsed.searchParams.get("module") || "").trim().toUpperCase();
      if (moduleParam === "VENDOR") {
        return "/vendor/forgot-password?error=recovery_link_invalid";
      }
      const safeModule = moduleParam || "ACADEMICS";
      return `/forgot-password?error=recovery_link_invalid&module=${encodeURIComponent(safeModule)}`;
    }
  } catch {
    // Fall through to generic forgot-password.
  }
  return "/forgot-password?error=recovery_link_invalid";
}

export function isPasswordResetDestination(next: string): boolean {
  try {
    return new URL(next, "http://local.invalid").pathname === "/reset-password";
  } catch {
    return false;
  }
}

/**
 * Collapse open redirects and nested callback loops to a safe relative path.
 */
export function safeAuthRedirectPath(value: string | null | undefined): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return "/";
  }
  try {
    const parsed = new URL(value, "http://local.invalid");
    if (
      parsed.origin !== "http://local.invalid" ||
      parsed.pathname === "/auth/callback" ||
      parsed.pathname.startsWith("/auth/callback/") ||
      parsed.pathname === "/auth/recover" ||
      parsed.pathname.startsWith("/auth/recover/")
    ) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

/**
 * Extract the app `next` path from resetPasswordForEmail / invite RedirectTo.
 * Accepts only same-origin https/http URLs whose path is /auth/callback with a
 * safe relative next, or a direct safe relative path.
 */
export function safeNextFromRedirectTo(
  redirectTo: string | null | undefined,
  allowedOrigins: string[],
): string | null {
  const raw = String(redirectTo ?? "").trim();
  if (!raw) return null;

  if (raw.startsWith("/")) {
    const safe = safeAuthRedirectPath(raw);
    return safe === "/" ? null : safe;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  const originAllowed = allowedOrigins.some((origin) => {
    try {
      return new URL(origin).origin === parsed.origin;
    } catch {
      return false;
    }
  });
  if (!originAllowed) return null;

  if (parsed.pathname === "/auth/callback" || parsed.pathname.startsWith("/auth/callback/")) {
    const nested = safeAuthRedirectPath(parsed.searchParams.get("next"));
    return nested === "/" ? null : nested;
  }

  const asPath = `${parsed.pathname}${parsed.search}`;
  const safe = safeAuthRedirectPath(asPath);
  return safe === "/" ? null : safe;
}

/**
 * Resolve the post-verify destination for recovery/invite.
 * Recovery defaults to /reset-password (module may be added from RedirectTo).
 */
export function resolveRecoveryNext(input: {
  nextParam: string | null;
  redirectToParam: string | null;
  allowedOrigins: string[];
  otpType: "invite" | "recovery" | null;
}): string {
  const fromNext = safeAuthRedirectPath(input.nextParam);
  if (fromNext !== "/") {
    return fromNext;
  }

  const fromRedirectTo = safeNextFromRedirectTo(input.redirectToParam, input.allowedOrigins);
  if (fromRedirectTo) {
    return fromRedirectTo;
  }

  if (input.otpType === "recovery" || input.otpType === "invite") {
    return DEFAULT_RESET_NEXT;
  }

  return "/";
}

export function isValidTokenHash(value: string | null | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return false;
  return !/[\s\u0000-\u001f\u007f]/.test(trimmed);
}

export type AllowedOtpType = "invite" | "recovery";

export function parseAllowedOtpType(value: string | null | undefined): AllowedOtpType | null {
  if (value === "invite" || value === "recovery") {
    return value;
  }
  return null;
}
