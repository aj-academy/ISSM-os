import { NextResponse, type NextRequest } from "next/server";
import { RECOVERY_STATE_COOKIE } from "@/lib/auth/recovery-state";
import {
  isProtectedModulePath,
  loginPathForNext,
  safeReturnPath,
} from "@/lib/modules/paths";
import { redirectWithSessionCookies, refreshSession } from "@/server/db/middleware-client";

/** Public static / notification paths that must never trigger Auth getUser/refresh. */
function isAuthExemptPath(pathname: string): boolean {
  if (
    pathname === "/sw.js" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/favicon.ico" ||
    pathname.startsWith("/api/health") ||
    pathname.startsWith("/api/academics/") ||
    pathname.startsWith("/api/notifications")
  ) {
    return true;
  }
  return /\.(?:svg|png|jpg|jpeg|gif|webp|js|css|map|woff2?|ttf|ico|webmanifest)$/i.test(
    pathname,
  );
}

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
  // Belt-and-suspenders with matcher: /sw.js + notification polls must not refresh tokens.
  if (isAuthExemptPath(pathname)) {
    return NextResponse.next();
  }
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
  // Matcher is best-effort; isAuthExemptPath() is authoritative for skipping refresh.
  // /api/academics/* and /api/notifications* enforce getUser + RLS in route handlers.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/health|api/academics/|api/notifications|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
