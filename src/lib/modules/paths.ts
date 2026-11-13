import type { RoleCode } from "@/types/roles";
import { ROLE_PRIORITY } from "@/types/roles";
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

export function loginPathForNext(nextPath: string | null | undefined) {
  if (!nextPath) return "/login";
  const pathname = nextPath.split("?")[0] ?? nextPath;
  if (isGlobalSuperAdminPath(pathname)) return "/super-admin/login";
  const moduleCode = moduleFromPathname(pathname);
  // Deep links keep module login URLs for return-to-module familiarity;
  // those pages use the same smart login (email/password only).
  return moduleCode ? MODULE_LOGIN[moduleCode] : "/login";
}

export function isModuleLoginPath(pathname: string) {
  return (
    pathname === "/login" ||
    pathname === "/access-pending" ||
    pathname === "/academics/login" ||
    pathname === "/admissions/login" ||
    pathname === "/placements/login" ||
    pathname === "/super-admin/login"
  );
}

export function isGlobalSuperAdminPath(pathname: string) {
  return pathname === "/super-admin" || pathname.startsWith("/super-admin/");
}

export function isProtectedModulePath(pathname: string) {
  if (isModuleLoginPath(pathname)) return false;
  if (isGlobalSuperAdminPath(pathname)) return true;
  return Boolean(moduleFromPathname(pathname));
}

export function loginPathForGlobalOrModule(nextPath: string | null | undefined) {
  return loginPathForNext(nextPath);
}

export function moduleDeniedPath(moduleCode: OsModule) {
  return `${MODULE_DENIED}?module=${moduleCode}`;
}

export function safeAppPath(value: string | null | undefined, fallback = "/login") {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  return value;
}

export function pathIsInsideModule(path: string, moduleCode: OsModule) {
  const pathname = path.split("?")[0] ?? path;
  return moduleFromPathname(pathname) === moduleCode;
}
