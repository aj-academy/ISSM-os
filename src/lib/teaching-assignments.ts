import type { MappingListQuery } from "@/types/academic-mapping";

export const TEACHING_ASSIGNMENT_TYPES = ["SUBJECT", "CLASS_TEACHER", "ALL"] as const;
export type TeachingAssignmentTypeFilter = (typeof TEACHING_ASSIGNMENT_TYPES)[number];

export type TeachingAssignmentRow = {
  id: string;
  assignmentType: "SUBJECT" | "CLASS_TEACHER";
  status: "ACTIVE" | "ENDED" | "CLOSED";
  campusName: string;
  programmeName: string;
  academicYearName: string;
  batchName: string;
  semesterName: string;
  sectionName: string;
  subjectName: string;
  facultyName: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  changeReason?: string | null;
  /** Subject faculty assignment id, or class-teacher assignment id */
  recordId: string;
  /** For class teacher actions */
  sectionId: string | null;
  facultyProfileId: string | null;
  facultyUserId: string | null;
  programmeId: string | null;
  batchId: string | null;
  semesterId: string | null;
  subjectId: string | null;
  academicYearId: string | null;
  updatedAt: string;
};

export type TeachingAssignmentsListQuery = MappingListQuery & {
  assignmentType: TeachingAssignmentTypeFilter;
  academicYearId?: string;
};

export function assignmentTypeLabel(type: TeachingAssignmentRow["assignmentType"]) {
  return type === "CLASS_TEACHER" ? "Class Teacher" : "Subject Faculty";
}

export function assignmentStatusLabel(status: TeachingAssignmentRow["status"]) {
  if (status === "CLOSED") return "Ended";
  if (status === "ENDED") return "Ended";
  return "Active";
}
