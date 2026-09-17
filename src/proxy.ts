import { NextResponse, type NextRequest } from "next/server";
import {
  isModuleLoginPath,
  isProtectedModulePath,
  loginPathForNext,
  MODULE_DASHBOARD,
  moduleFromPathname,
} from "@/lib/modules/paths";
import { refreshSession } from "@/server/db/middleware-client";

const AUTH_PATHS = new Set([
  "/login",
  "/academics/login",
  "/admissions/login",
  "/placements/login",
  "/super-admin/login",
  "/forgot-password",
  "/reset-password",
]);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const { response, user } = await refreshSession(request);

  if (isProtectedModulePath(pathname) && !user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = loginPathForNext(pathname);
    loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  if (user && isModuleLoginPath(pathname)) {
    const homeUrl = request.nextUrl.clone();
    if (pathname === "/super-admin/login") {
      homeUrl.pathname = "/super-admin/dashboard";
    } else {
      const moduleCode = moduleFromPathname(pathname) ?? "ACADEMICS";
      homeUrl.pathname = MODULE_DASHBOARD[moduleCode];
    }
    homeUrl.search = "";
    return NextResponse.redirect(homeUrl);
  }

  if (user && AUTH_PATHS.has(pathname) && pathname === "/forgot-password") {
    return response;
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
