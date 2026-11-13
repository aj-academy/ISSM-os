import type { AcademicMarksWorkflowStatusOrNone } from "@/types/academic-marks";
import {
  ACADEMIC_MARK_ENTRY_STATUS_LABELS,
  ACADEMIC_MARKS_WORKFLOW_STATUS_LABELS,
  type AcademicMarkEntryStatus,
} from "@/types/academic-marks";

export const ADMIN_MARKS_PATH = "/academics/admin/marks";
export const COORDINATOR_MARKS_PATH = "/academics/coordinator/marks";
export const FACULTY_MARKS_PATH = "/academics/faculty/marks";

export type MarksWorkspaceRole = "ACADEMIC_ADMIN" | "FACULTY_COORDINATOR" | "FACULTY";

export type MarksListDisplayStatus = "NOT_STARTED" | "DRAFT" | "SUBMITTED" | "LOCKED";

export function marksListDisplayStatus(
  marksStatus: AcademicMarksWorkflowStatusOrNone,
): MarksListDisplayStatus {
  if (marksStatus == null) return "NOT_STARTED";
  return marksStatus;
}

export function marksListDisplayLabel(status: MarksListDisplayStatus) {
  if (status === "NOT_STARTED") return "Not started";
  return ACADEMIC_MARKS_WORKFLOW_STATUS_LABELS[status];
}

export function marksPublishedLabel(resultsPublishedAt: string | null) {
  return resultsPublishedAt ? "Published" : "Not published";
}

export function markEntryStatusLabel(status: AcademicMarkEntryStatus) {
  return ACADEMIC_MARK_ENTRY_STATUS_LABELS[status];
}

export function marksFieldEnabled(status: AcademicMarkEntryStatus) {
  return status === "PRESENT";
}

export function marksBasePathForRole(role: MarksWorkspaceRole) {
  if (role === "ACADEMIC_ADMIN") return ADMIN_MARKS_PATH;
  if (role === "FACULTY_COORDINATOR") return COORDINATOR_MARKS_PATH;
  return FACULTY_MARKS_PATH;
}

export type MarksEligibleAssessmentRow = {
  id: string;
  title: string;
  assessmentType: string;
  subjectLabel: string;
  sectionLabel: string;
  programmeLabel: string;
  programmeCode: string;
  batchLabel: string;
  semesterLabel: string;
  startsAt: string;
  maximumMarks: number;
  marksStatus: AcademicMarksWorkflowStatusOrNone;
  resultsPublishedAt: string | null;
};

export type MarksBucket = "internal" | "pgpm" | "mba";

const INTERNAL_MARKS_TYPES = new Set(["INTERNAL_TEST", "MODEL_EXAM", "SEMESTER_EXAM"]);

export function isPgpmProgramme(codeOrLabel: string | null | undefined) {
  const value = String(codeOrLabel ?? "").trim().toUpperCase();
  return value === "PGPM" || value.includes("PGPM");
}

export function isMbaProgramme(codeOrLabel: string | null | undefined) {
  const value = String(codeOrLabel ?? "").trim().toUpperCase();
  return value === "MBA" || value.includes("MBA");
}

/**
 * Physical exam categories.
 * PGPM programme rows stay on PGPM.
 * Internal / model / semester papers stay on Internal (including MBA internals).
 * Remaining MBA papers stay on MBA.
 */
export function marksBucketForRow(row: Pick<MarksEligibleAssessmentRow, "assessmentType" | "programmeCode" | "programmeLabel">): MarksBucket {
  if (isPgpmProgramme(row.programmeCode) || isPgpmProgramme(row.programmeLabel)) {
    return "pgpm";
  }
  if (INTERNAL_MARKS_TYPES.has(row.assessmentType)) return "internal";
  if (isMbaProgramme(row.programmeCode) || isMbaProgramme(row.programmeLabel)) return "mba";
  return "mba";
}

export function filterMarksByBucket(items: MarksEligibleAssessmentRow[], bucket: MarksBucket) {
  return items.filter((item) => marksBucketForRow(item) === bucket);
}

/** Tab filter. Internal is exam kind. PGPM and MBA are programme scopes. */
export function marksRowMatchesCategory(
  row: { assessmentType?: string; programmeLabel?: string; programmeCode?: string },
  category: MarksBucket,
) {
  if (category === "pgpm") return isPgpmProgramme(row.programmeCode) || isPgpmProgramme(row.programmeLabel);
  if (category === "mba") return isMbaProgramme(row.programmeCode) || isMbaProgramme(row.programmeLabel);
  return INTERNAL_MARKS_TYPES.has(String(row.assessmentType ?? ""));
}

export type MarksWorkspaceAssessment = MarksEligibleAssessmentRow & {
  marksStartedAt: string | null;
  marksSubmittedAt: string | null;
  marksSubmittedBy: string | null;
  marksLockedAt: string | null;
  marksLockedBy: string | null;
  resultsPublishedBy: string | null;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string;
  institutionId: string;
};

export type MarksRosterEditRow = {
  studentProfileId: string;
  studentName: string;
  registerNumber: string;
  entryStatus: AcademicMarkEntryStatus;
  marksObtained: number | null;
  remarks: string | null;
  markRowId: string | null;
};

export type MarksCorrectionSummary = {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reason: string;
  requestedAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;
};

export function canSaveMarksDraft(status: AcademicMarksWorkflowStatusOrNone) {
  return status === null || status === "DRAFT";
}

export function canSubmitMarks(status: AcademicMarksWorkflowStatusOrNone) {
  return status === "DRAFT";
}

export function canLockMarks(role: MarksWorkspaceRole, status: AcademicMarksWorkflowStatusOrNone) {
  return (role === "ACADEMIC_ADMIN" || role === "FACULTY_COORDINATOR") && status === "SUBMITTED";
}

export function canPublishMarks(role: MarksWorkspaceRole, status: AcademicMarksWorkflowStatusOrNone) {
  return role === "ACADEMIC_ADMIN" && status === "LOCKED";
}

export function canRequestMarksCorrection(
  status: AcademicMarksWorkflowStatusOrNone,
  hasPending: boolean,
) {
  return status === "LOCKED" && !hasPending;
}

export function canReviewMarksCorrection(role: MarksWorkspaceRole, hasPending: boolean) {
  return (role === "ACADEMIC_ADMIN" || role === "FACULTY_COORDINATOR") && hasPending;
}
