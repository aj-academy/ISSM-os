import type { AcademicAnnouncementAccessRole } from "@/types/academic-announcements";
import { academicsPath } from "@/lib/modules/paths";

export const ADMIN_ANNOUNCEMENTS_PATH = "/academics/admin/announcements";
export const COORDINATOR_ANNOUNCEMENTS_PATH = "/academics/coordinator/announcements";
export const FACULTY_ANNOUNCEMENTS_PATH = "/academics/faculty/announcements";
export const STUDENT_ANNOUNCEMENTS_PATH = "/academics/student/announcements";

export function announcementsBasePathForRole(role: AcademicAnnouncementAccessRole) {
  if (role === "ACADEMIC_ADMIN") return ADMIN_ANNOUNCEMENTS_PATH;
  if (role === "FACULTY_COORDINATOR") return COORDINATOR_ANNOUNCEMENTS_PATH;
  if (role === "FACULTY") return FACULTY_ANNOUNCEMENTS_PATH;
  return STUDENT_ANNOUNCEMENTS_PATH;
}

export function announcementsNavHref(role: AcademicAnnouncementAccessRole) {
  return academicsPath(announcementsBasePathForRole(role));
}

export function announcementsComposeEnabled(
  persistence: "READY" | "UNAVAILABLE" | "NOT_CONFIGURED",
  canCreate: boolean,
) {
  return persistence === "READY" && canCreate;
}
