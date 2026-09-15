import { NextResponse, type NextRequest } from "next/server";
import { refreshSession } from "@/server/db/middleware-client";

const AUTH_PATHS = new Set(["/login", "/forgot-password"]);

function isProtectedPath(pathname: string) {
  return (
    pathname.startsWith("/super-admin") ||
    pathname.startsWith("/coordinator") ||
    pathname.startsWith("/faculty") ||
    pathname.startsWith("/student")
  );
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const { response, user } = await refreshSession(request);

  if (isProtectedPath(pathname) && !user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (user && AUTH_PATHS.has(pathname)) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    homeUrl.search = "";
    return NextResponse.redirect(homeUrl);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
