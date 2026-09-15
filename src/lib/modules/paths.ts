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
  SUPER_ADMIN: "/academics/super-admin",
  FACULTY_COORDINATOR: "/academics/coordinator",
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
  if (
    pathname === "/super-admin" ||
    pathname.startsWith("/super-admin/") ||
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
  if (
    pathname.startsWith("/super-admin") ||
    pathname.startsWith("/coordinator") ||
    pathname.startsWith("/faculty") ||
    pathname.startsWith("/student")
  ) {
    return "ACADEMICS";
  }
  return parseOsModule(new URLSearchParams(pathname.split("?")[1] ?? "").get("module"));
}

export function loginPathForNext(nextPath: string | null | undefined) {
  if (!nextPath) return MODULE_LOGIN.ACADEMICS;
  const moduleCode = moduleFromPathname(nextPath.split("?")[0] ?? nextPath);
  return moduleCode ? MODULE_LOGIN[moduleCode] : MODULE_LOGIN.ACADEMICS;
}

export function isModuleLoginPath(pathname: string) {
  return (
    pathname === "/login" ||
    pathname === "/academics/login" ||
    pathname === "/admissions/login" ||
    pathname === "/placements/login"
  );
}

export function isProtectedModulePath(pathname: string) {
  if (isModuleLoginPath(pathname)) return false;
  return Boolean(moduleFromPathname(pathname));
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
