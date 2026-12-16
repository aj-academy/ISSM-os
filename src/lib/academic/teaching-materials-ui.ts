import { academicsPath } from "@/lib/modules/paths";

export const FACULTY_TEACHING_MATERIALS_PATH = "/academics/faculty/teaching-materials";
export const STUDENT_TEACHING_MATERIALS_PATH = "/academics/student/teaching-materials";

export function facultyTeachingMaterialsNavHref() {
  return academicsPath(FACULTY_TEACHING_MATERIALS_PATH);
}

export function studentTeachingMaterialsNavHref() {
  return academicsPath(STUDENT_TEACHING_MATERIALS_PATH);
}

export function teachingMaterialsUploadEnabled(
  persistence: "READY" | "UNAVAILABLE" | "NOT_CONFIGURED",
) {
  return persistence === "READY";
}
