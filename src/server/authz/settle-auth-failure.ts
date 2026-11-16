import "server-only";

import { isRedirectError } from "next/dist/client/components/redirect-error";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isAppError } from "@/lib/errors/app-error";
import type { OsModule } from "@/lib/modules/catalog";
import {
  ACCESS_DENIED_PATH,
  GLOBAL_LOGIN,
  MODULE_LOGIN,
  SMART_LOGIN,
  VENDOR_LOGIN,
  loginHrefWithReturn,
  moduleDeniedPath,
  safeReturnPath,
} from "@/lib/modules/paths";
import { withAuthReason } from "@/lib/session/auth-reasons";

export type AuthFailureScope = OsModule | "GLOBAL" | "VENDOR" | "SMART";

function fallbackLogin(scope: AuthFailureScope) {
  if (scope === "GLOBAL") return GLOBAL_LOGIN;
  if (scope === "VENDOR") return VENDOR_LOGIN;
  if (scope === "SMART") return SMART_LOGIN;
  return MODULE_LOGIN[scope];
}

function isControlFlow(error: unknown) {
  if (isRedirectError(error)) return true;
  if (error && typeof error === "object" && "digest" in error) {
    const digest = String((error as { digest?: unknown }).digest ?? "");
    return digest.includes("NEXT_REDIRECT") || digest.includes("NEXT_HTTP_ERROR_FALLBACK");
  }
  return false;
}

/** Path the proxy stamped for this request. Never trusts an open redirect. */
export async function requestReturnPath() {
  try {
    const headerStore = await headers();
    const pathname = headerStore.get("x-issm-pathname") ?? "";
    const search = headerStore.get("x-issm-search") ?? "";
    if (!pathname.startsWith("/") || pathname.startsWith("//") || pathname.includes("\\")) return "";
    if (pathname.length > 512) return "";
    const safeSearch =
      search.startsWith("?") && search.length <= 512 && !search.includes("\\") ? search : "";
    return safeReturnPath(`${pathname}${safeSearch}`);
  } catch {
    return "";
  }
}

/**
 * Authentication and permission failures.
 * Missing sessions go to the login for this scope.
 * Permission failures stay on an access-denied page.
 * Data and network failures are rethrown so the current page can retry.
 */
export async function settleRouteAuthFailure(
  error: unknown,
  scope: AuthFailureScope,
): Promise<never> {
  if (isControlFlow(error)) {
    throw error;
  }

  if (isAppError(error) && error.code === "UNAUTHENTICATED") {
    const next = await requestReturnPath();
    // Preserve validated return path and explain why login is required.
    redirect(
      withAuthReason(loginHrefWithReturn(next, fallbackLogin(scope)), "session_expired"),
    );
  }

  if (isAppError(error) && error.code === "NOT_FOUND") {
    notFound();
  }

  if (
    !isAppError(error) ||
    error.code === "INTERNAL_ERROR" ||
    error.code === "RATE_LIMITED" ||
    error.code === "CONFLICT" ||
    error.code === "VALIDATION_ERROR"
  ) {
    throw error;
  }

  if (
    scope !== "GLOBAL" &&
    scope !== "VENDOR" &&
    scope !== "SMART" &&
    error.safeMessage.includes("ISSM module")
  ) {
    redirect(moduleDeniedPath(scope));
  }

  redirect(ACCESS_DENIED_PATH);
}
