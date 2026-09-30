export const ACADEMIC_MARK_ENTRY_STATUSES = [
  "PRESENT",
  "ABSENT",
  "WITHHELD",
  "NOT_EVALUATED",
] as const;
export type AcademicMarkEntryStatus = (typeof ACADEMIC_MARK_ENTRY_STATUSES)[number];

export const ACADEMIC_MARK_ENTRY_STATUS_LABELS: Record<AcademicMarkEntryStatus, string> = {
  PRESENT: "Present",
  ABSENT: "Absent",
  WITHHELD: "Withheld",
  NOT_EVALUATED: "Not evaluated",
};

/** Statuses allowed after submit (NOT_EVALUATED forbidden). */
export const ACADEMIC_MARK_SUBMITTED_ENTRY_STATUSES = [
  "PRESENT",
  "ABSENT",
  "WITHHELD",
] as const satisfies readonly AcademicMarkEntryStatus[];

export const ACADEMIC_MARKS_WORKFLOW_STATUSES = ["DRAFT", "SUBMITTED", "LOCKED"] as const;
export type AcademicMarksWorkflowStatus = (typeof ACADEMIC_MARKS_WORKFLOW_STATUSES)[number];

export const ACADEMIC_MARKS_WORKFLOW_STATUS_LABELS: Record<AcademicMarksWorkflowStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  LOCKED: "Locked",
};

/** NULL means Marks workflow has never started. */
export type AcademicMarksWorkflowStatusOrNone = AcademicMarksWorkflowStatus | null;

export const ACADEMIC_MARKS_CORRECTION_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type AcademicMarksCorrectionStatus = (typeof ACADEMIC_MARKS_CORRECTION_STATUSES)[number];

export const ACADEMIC_MARKS_CORRECTION_DECISIONS = ["APPROVE", "REJECT"] as const;
export type AcademicMarksCorrectionDecision = (typeof ACADEMIC_MARKS_CORRECTION_DECISIONS)[number];

export const ACADEMIC_MARKS_AUDIT_ACTIONS = [
  "MARKS_DRAFT_SAVE",
  "MARKS_SUBMIT",
  "MARKS_LOCK",
  "MARKS_CORRECTION_REQUEST",
  "MARKS_CORRECTION_APPROVE",
  "MARKS_CORRECTION_REJECT",
  "MARKS_PUBLISH",
] as const;
export type AcademicMarksAuditAction = (typeof ACADEMIC_MARKS_AUDIT_ACTIONS)[number];

export type AcademicAssessmentMark = {
  id: string;
  institution_id: string;
  assessment_id: string;
  student_profile_id: string;
  entry_status: AcademicMarkEntryStatus;
  marks_obtained: number | null;
  remarks: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type AcademicAssessmentMarkRosterRow = AcademicAssessmentMark & {
  student_full_name: string;
  register_number: string | null;
};

export type AcademicAssessmentMarksWorkflow = {
  assessment_id: string;
  marks_status: AcademicMarksWorkflowStatusOrNone;
  marks_started_at: string | null;
  marks_submitted_at: string | null;
  marks_submitted_by: string | null;
  marks_locked_at: string | null;
  marks_locked_by: string | null;
  results_published_at: string | null;
  results_published_by: string | null;
};

export type AcademicAssessmentMarkDraftEntry = {
  student_profile_id: string;
  entry_status: AcademicMarkEntryStatus;
  marks_obtained: number | null;
  remarks: string | null;
};

export type AcademicAssessmentMarkCorrectionRequest = {
  id: string;
  institution_id: string;
  assessment_id: string;
  requested_by: string;
  reason: string;
  status: AcademicMarksCorrectionStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
};

export type AcademicAssessmentMarksPublicationState = {
  assessment_id: string;
  results_published_at: string | null;
  results_published_by: string | null;
  is_published: boolean;
};

export type AcademicAssessmentMarksSubmissionState = {
  assessment_id: string;
  marks_status: AcademicMarksWorkflowStatusOrNone;
  total_rows: number;
  not_evaluated_count: number;
  can_submit: boolean;
};
