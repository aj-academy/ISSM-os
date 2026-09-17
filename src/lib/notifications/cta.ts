import type { RoleCode } from "@/types/roles";
import { isGlobalSuperAdminRole, isModuleAdminRole } from "@/types/roles";
import { academicsPath, rewriteLegacyAcademicPath } from "@/lib/modules/paths";

export function notificationsInboxPath(roles: RoleCode[]) {
  if (isGlobalSuperAdminRole(roles) || isModuleAdminRole(roles)) {
    return academicsPath("/academics/admin/notifications");
  }
  if (roles.includes("FACULTY_COORDINATOR")) return academicsPath("/academics/coordinator/notifications");
  if (roles.includes("FACULTY")) return academicsPath("/academics/faculty/notifications");
  return academicsPath("/academics/student/notifications");
}

export function notificationsHrefFromRoleLabel(roleLabel: string) {
  if (
    roleLabel === "Admin" ||
    roleLabel === "Super Admin" ||
    roleLabel === "Global Super Admin"
  ) {
    return academicsPath("/academics/admin/notifications");
  }
  if (roleLabel === "Faculty Coordinator") return academicsPath("/academics/coordinator/notifications");
  if (roleLabel === "Faculty") return academicsPath("/academics/faculty/notifications");
  if (roleLabel === "Student") return academicsPath("/academics/student/notifications");
  return null;
}

export function timetableCtaPath(kind: "STUDENT" | "FACULTY", weekDate?: string | null) {
  const base = kind === "FACULTY" ? academicsPath("/academics/faculty/timetable") : academicsPath("/academics/student/timetable");
  if (weekDate && /^\d{4}-\d{2}-\d{2}$/.test(weekDate)) {
    return `${base}?week=${weekDate}`;
  }
  return base;
}

export function safeCtaPath(path: string | null | undefined) {
  if (!path) return null;
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    return null;
  }
  return rewriteLegacyAcademicPath(path);
}

export function deepLinkForRole(eventKey: string, role: RoleCode, weekDate?: string | null) {
  if (eventKey.startsWith("TIMETABLE_")) {
    if (role === "SUPER_ADMIN" || role === "GLOBAL_SUPER_ADMIN" || role === "MODULE_ADMIN") {
      return weekDate
        ? `${academicsPath("/academics/admin/timetable")}?date=${weekDate}`
        : academicsPath("/academics/admin/timetable");
    }
    if (role === "FACULTY_COORDINATOR") {
      return weekDate
        ? `${academicsPath("/academics/coordinator/timetable")}?date=${weekDate}`
        : academicsPath("/academics/coordinator/timetable");
    }
    if (role === "FACULTY") return timetableCtaPath("FACULTY", weekDate);
    return timetableCtaPath("STUDENT", weekDate);
  }
  return notificationsInboxPath([role]);
}
