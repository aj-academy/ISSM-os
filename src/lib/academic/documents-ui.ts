import type { AcademicDocumentAccessRole } from "@/types/academic-documents";
import { academicsPath } from "@/lib/modules/paths";

export const ADMIN_DOCUMENTS_PATH = "/academics/admin/documents";
export const COORDINATOR_DOCUMENTS_PATH = "/academics/coordinator/documents";
export const FACULTY_DOCUMENTS_PATH = "/academics/faculty/teaching-materials";
export const STUDENT_DOCUMENTS_PATH = "/academics/student/documents";

export function documentsBasePathForRole(role: AcademicDocumentAccessRole) {
  if (role === "ACADEMIC_ADMIN") return ADMIN_DOCUMENTS_PATH;
  if (role === "FACULTY_COORDINATOR") return COORDINATOR_DOCUMENTS_PATH;
  if (role === "FACULTY") return FACULTY_DOCUMENTS_PATH;
  return STUDENT_DOCUMENTS_PATH;
}

export function documentsNavHref(role: AcademicDocumentAccessRole) {
  return academicsPath(documentsBasePathForRole(role));
}

export function documentsUploadEnabled(persistence: "READY" | "UNAVAILABLE" | "NOT_CONFIGURED") {
  return persistence === "READY";
}

export function documentsArchiveEnabled(persistence: "READY" | "UNAVAILABLE" | "NOT_CONFIGURED") {
  return persistence === "READY";
}

export function documentsDownloadEnabled(persistence: "READY" | "UNAVAILABLE" | "NOT_CONFIGURED") {
  return persistence === "READY";
}
