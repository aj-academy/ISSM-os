import type { NextRequest } from "next/server";
import { RECOVERY_STATE_COOKIE } from "@/lib/auth/recovery-state";
import {
  isProtectedModulePath,
  loginPathForNext,
  safeReturnPath,
} from "@/lib/modules/paths";
import { redirectWithSessionCookies, refreshSession } from "@/server/db/middleware-client";

/**
 * Module login pages are always public.
 * Do NOT redirect authenticated users away from login pages — that caused
 * wrong-module sessions to land on protected dashboards → /modules/denied
 * or /unauthorized. Authorization runs only on protected routes / after login submit.
 *
 * Temporary Auth/network probe failures must not force a login redirect when
 * the browser still holds session cookies. Genuine missing sessions still redirect.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const { response, user, cookiesToSet, authProbe } = await refreshSession(request);

  response.headers.set(
    "Permissions-Policy",
    pathname.startsWith("/met/")
      ? "camera=(self), microphone=(), geolocation=(), payment=()"
      : "camera=(), microphone=(), geolocation=(), payment=()",
  );

  if (isProtectedModulePath(pathname) && request.cookies.get(RECOVERY_STATE_COOKIE)?.value) {
    const resetUrl = request.nextUrl.clone();
    resetUrl.pathname = "/reset-password";
    resetUrl.search = "";
    return redirectWithSessionCookies(resetUrl, cookiesToSet);
  }

  const missingSession = !user && authProbe !== "unreachable";
  if (isProtectedModulePath(pathname) && missingSession) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = loginPathForNext(pathname);
    loginUrl.search = "";
    const resume = safeReturnPath(pathname + request.nextUrl.search);
    if (resume) {
      loginUrl.searchParams.set("next", resume);
    }
    // Preserve any cookie writes from the refresh attempt on the redirect.
    return redirectWithSessionCookies(loginUrl, cookiesToSet);
  }

  if (isProtectedModulePath(pathname) && !response.headers.has("Cache-Control")) {
    response.headers.set("Cache-Control", "private, no-store, no-cache, must-revalidate");
  }

  return response;
}

export const config = {
  // /api/health stays light; /api/academics/* enforces canonical getUser + RLS in each route handler.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/health|api/academics/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
