import type { RoleCode } from "@/types/roles";

export function notificationsInboxPath(roles: RoleCode[]) {
  if (roles.includes("SUPER_ADMIN")) return "/super-admin/notifications";
  if (roles.includes("FACULTY_COORDINATOR")) return "/coordinator/notifications";
  if (roles.includes("FACULTY")) return "/faculty/notifications";
  return "/student/notifications";
}

export function notificationsHrefFromRoleLabel(roleLabel: string) {
  if (roleLabel === "Super Admin") return "/super-admin/notifications";
  if (roleLabel === "Faculty Coordinator") return "/coordinator/notifications";
  if (roleLabel === "Faculty") return "/faculty/notifications";
  if (roleLabel === "Student") return "/student/notifications";
  return null;
}

export function timetableCtaPath(kind: "STUDENT" | "FACULTY", weekDate?: string | null) {
  const base = kind === "FACULTY" ? "/faculty/timetable" : "/student/timetable";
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
  return path;
}

export function deepLinkForRole(eventKey: string, role: RoleCode, weekDate?: string | null) {
  if (eventKey.startsWith("TIMETABLE_")) {
    if (role === "SUPER_ADMIN") {
      return weekDate ? `/super-admin/timetable?date=${weekDate}` : "/super-admin/timetable";
    }
    if (role === "FACULTY_COORDINATOR") {
      return weekDate ? `/coordinator/timetable?date=${weekDate}` : "/coordinator/timetable";
    }
    if (role === "FACULTY") return timetableCtaPath("FACULTY", weekDate);
    return timetableCtaPath("STUDENT", weekDate);
  }
  return notificationsInboxPath([role]);
}
