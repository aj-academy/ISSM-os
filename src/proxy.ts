import type { NextRequest } from "next/server";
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
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const { response, user, cookiesToSet } = await refreshSession(request);

  response.headers.set(
    "Permissions-Policy",
    pathname.startsWith("/met/")
      ? "camera=(self), microphone=(), geolocation=(), payment=()"
      : "camera=(), microphone=(), geolocation=(), payment=()",
  );

  if (isProtectedModulePath(pathname) && !user) {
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

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
