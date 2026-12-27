import type { RoleCode } from "@/types/roles";
import { ROLE_PRIORITY } from "@/types/roles";
import { sanitizeReturnPath } from "@/lib/auth/session-policy";
import { type OsModule, parseOsModule } from "@/lib/modules/catalog";

export const MODULE_LOGIN: Record<OsModule, string> = {
  ACADEMICS: "/academics/login",
  ADMISSIONS: "/admissions/login",
  PLACEMENTS: "/placements/login",
};

export const MODULE_DASHBOARD: Record<OsModule, string> = {
  ACADEMICS: "/academics/dashboard",
  ADMISSIONS: "/admissions/dashboard",
  PLACEMENTS: "/placements/dashboard",
};

export const MODULE_DENIED = "/modules/denied";
export const MODULE_SELECT_PATH = "/modules/select";

const ACADEMIC_ROLE_HOME: Record<RoleCode, string> = {
  GLOBAL_SUPER_ADMIN: "/academics/admin",
  MODULE_ADMIN: "/academics/admin",
  SUPER_ADMIN: "/academics/admin",
  FACULTY_COORDINATOR: "/academics/coordinator",
  PLACEMENT_COORDINATOR: "/placements/coordinator",
  FACULTY: "/academics/faculty",
  STUDENT: "/academics/student",
};

export function academicsPath(path: string) {
  if (!path.startsWith("/")) return `/academics/${path}`;
  if (
    path.startsWith("/academics/") ||
    path === "/academics" ||
    path.startsWith("/admissions/") ||
    path === "/admissions" ||
    path.startsWith("/placements/") ||
    path === "/placements"
  ) {
    return path;
  }
  return `/academics${path}`;
}

export function rewriteLegacyAcademicPath(path: string) {
  const [pathname, search = ""] = path.split("?");
  const suffix = search ? `?${search}` : "";
  if (pathname === "/academics/super-admin" || pathname.startsWith("/academics/super-admin/")) {
    return `${pathname.replace(/^\/academics\/super-admin/, "/academics/admin")}${suffix}`;
  }
  if (
    pathname === "/coordinator" ||
    pathname.startsWith("/coordinator/") ||
    pathname === "/faculty" ||
    pathname.startsWith("/faculty/") ||
    pathname === "/student" ||
    pathname.startsWith("/student/")
  ) {
    return `/academics${pathname}${suffix}`;
  }
  return path;
}

export function pickAcademicLandingPath(roles: RoleCode[]) {
  for (const role of ROLE_PRIORITY) {
    if (roles.includes(role)) {
      return ACADEMIC_ROLE_HOME[role];
    }
  }
  return "/unauthorized";
}

export function moduleFromPathname(pathname: string): OsModule | null {
  if (pathname === "/academics" || pathname.startsWith("/academics/")) return "ACADEMICS";
  if (pathname === "/admissions" || pathname.startsWith("/admissions/")) return "ADMISSIONS";
  if (pathname === "/placements" || pathname.startsWith("/placements/")) return "PLACEMENTS";
  // /super-admin is reserved for the global platform console (not Academics).
  if (
    pathname.startsWith("/coordinator") ||
    pathname.startsWith("/faculty") ||
    pathname.startsWith("/student")
  ) {
    return "ACADEMICS";
  }
  return parseOsModule(new URLSearchParams(pathname.split("?")[1] ?? "").get("module"));
}

export const SMART_LOGIN = "/login";
export const VENDOR_LOGIN = "/vendor/login";
export const GLOBAL_LOGIN = "/super-admin/login";
export const ACCESS_DENIED_PATH = "/unauthorized";

export function isVendorAppPath(pathname: string) {
  return pathname === "/vendor" || pathname.startsWith("/vendor/");
}

export function isVendorPublicPath(pathname: string) {
  return pathname === "/vendor/login" || pathname === "/vendor/forgot-password";
}

export function loginPathForNext(nextPath: string | null | undefined) {
  if (!nextPath) return SMART_LOGIN;
  const pathname = nextPath.split("?")[0] ?? nextPath;
  if (isGlobalSuperAdminPath(pathname)) return GLOBAL_LOGIN;
  if (isVendorAppPath(pathname)) return VENDOR_LOGIN;
  const moduleCode = moduleFromPathname(pathname);
  // Deep links keep module login URLs for return-to-module familiarity;
  // those pages use the same smart login (email/password only).
  return moduleCode ? MODULE_LOGIN[moduleCode] : SMART_LOGIN;
}

/**
 * Relative return path safe to place in a login `next` query.
 * Rejects open redirects and routes that would bounce through the retired home chooser.
 * Strips password/token-like query keys while keeping filter and record context.
 */
export function safeReturnPath(value: string | null | undefined) {
  const safe = sanitizeReturnPath(safeAppPath(value, ""));
  if (!safe || safe === "/" || safe.length > 1024) return "";
  const pathname = safe.split("?")[0] ?? "";
  if (
    pathname === ACCESS_DENIED_PATH ||
    pathname === MODULE_DENIED ||
    pathname === MODULE_SELECT_PATH ||
    pathname === "/access-pending" ||
    pathname === "/offline" ||
    isModuleLoginPath(pathname) ||
    isVendorPublicPath(pathname) ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/student/login" ||
    pathname === "/academics/student/login"
  ) {
    return "";
  }
  return safe;
}

export function loginHrefWithReturn(
  nextPath: string | null | undefined,
  fallbackLogin = SMART_LOGIN,
) {
  const raw = safeAppPath(nextPath, "");
  const login = raw ? loginPathForNext(raw) : fallbackLogin;
  const safe = safeReturnPath(nextPath);
  if (!safe || safe.split("?")[0] === login) return login;
  return `${login}?next=${encodeURIComponent(safe)}`;
}

export function isModuleLoginPath(pathname: string) {
  return (
    pathname === "/login" ||
    pathname === "/access-pending" ||
    pathname === "/academics/login" ||
    pathname === "/admissions/login" ||
    pathname === "/placements/login" ||
    pathname === "/super-admin/login" ||
    isVendorPublicPath(pathname)
  );
}

export function isGlobalSuperAdminPath(pathname: string) {
  return pathname === "/super-admin" || pathname.startsWith("/super-admin/");
}

export function isProtectedModulePath(pathname: string) {
  if (isModuleLoginPath(pathname)) return false;
  if (pathname === MODULE_SELECT_PATH) return true;
  if (isVendorAppPath(pathname)) return !isVendorPublicPath(pathname);
  if (isGlobalSuperAdminPath(pathname)) return true;
  return Boolean(moduleFromPathname(pathname));
}

export function loginPathForGlobalOrModule(nextPath: string | null | undefined) {
  return loginPathForNext(nextPath);
}

export function moduleDeniedPath(moduleCode: OsModule) {
  return `${MODULE_DENIED}?module=${moduleCode}`;
}

export function safeAppPath(value: string | null | undefined, fallback = "/") {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  return value;
}

export function pathIsInsideModule(path: string, moduleCode: OsModule) {
  const pathname = path.split("?")[0] ?? path;
  return moduleFromPathname(pathname) === moduleCode;
}
