export const ACADEMIC_ASSESSMENT_TYPES = [
  "INTERNAL_TEST",
  "ASSIGNMENT",
  "QUIZ",
  "PRACTICAL",
  "PROJECT",
  "MODEL_EXAM",
  "SEMESTER_EXAM",
] as const;
export type AcademicAssessmentType = (typeof ACADEMIC_ASSESSMENT_TYPES)[number];

export const ACADEMIC_ASSESSMENT_TYPE_LABELS: Record<AcademicAssessmentType, string> = {
  INTERNAL_TEST: "Internal Test",
  ASSIGNMENT: "Assignment",
  QUIZ: "Quiz",
  PRACTICAL: "Practical",
  PROJECT: "Project",
  MODEL_EXAM: "Model Exam",
  SEMESTER_EXAM: "Semester Exam",
};

export const ACADEMIC_ASSESSMENT_STATUSES = [
  "DRAFT",
  "SCHEDULED",
  "COMPLETED",
  "CANCELLED",
] as const;
export type AcademicAssessmentStatus = (typeof ACADEMIC_ASSESSMENT_STATUSES)[number];

export const ACADEMIC_ASSESSMENT_STATUS_LABELS: Record<AcademicAssessmentStatus, string> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const STUDENT_VISIBLE_ACADEMIC_ASSESSMENT_STATUSES = [
  "SCHEDULED",
  "COMPLETED",
  "CANCELLED",
] as const satisfies readonly AcademicAssessmentStatus[];

/** One assessment covers exactly one subject in one section. */
export type AssessmentClassScope = {
  institutionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string;
};

/** Fixed at creation; no later action may change them. */
export const ACADEMIC_ASSESSMENT_IMMUTABLE_SCOPE_FIELDS = [
  "institution_id",
  "programme_id",
  "batch_id",
  "semester_id",
  "section_id",
  "subject_id",
] as const;
export type AcademicAssessmentScopeField = (typeof ACADEMIC_ASSESSMENT_IMMUTABLE_SCOPE_FIELDS)[number];

export type AcademicAssessment = {
  id: string;
  institution_id: string;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  subject_id: string;
  title: string;
  assessment_type: AcademicAssessmentType;
  status: AcademicAssessmentStatus;
  starts_at: string;
  ends_at: string | null;
  maximum_marks: number;
  instructions: string | null;
  cancellation_reason: string | null;
  /** Set on the first DRAFT -> SCHEDULED; stays null for a draft cancelled before scheduling. */
  student_visible_at: string | null;
  /** Marks workflow (Phase 1+). Null until first draft save. Independent of status. */
  marks_status?: "DRAFT" | "SUBMITTED" | "LOCKED" | null;
  marks_started_at?: string | null;
  marks_submitted_at?: string | null;
  marks_submitted_by?: string | null;
  marks_locked_at?: string | null;
  marks_locked_by?: string | null;
  results_published_at?: string | null;
  results_published_by?: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export const ACADEMIC_ASSESSMENT_ACTIONS = [
  "CREATE",
  "UPDATE_DRAFT",
  "SCHEDULE",
  "RESCHEDULE",
  "COMPLETE",
  "CANCEL",
] as const;
export type AcademicAssessmentAction = (typeof ACADEMIC_ASSESSMENT_ACTIONS)[number];

export const ACADEMIC_ASSESSMENT_AUDIT_ACTIONS = [
  "ASSESSMENT_CREATE",
  "ASSESSMENT_UPDATE",
  "ASSESSMENT_SCHEDULE",
  "ASSESSMENT_RESCHEDULE",
  "ASSESSMENT_COMPLETE",
  "ASSESSMENT_CANCEL",
] as const;
export type AcademicAssessmentAuditAction = (typeof ACADEMIC_ASSESSMENT_AUDIT_ACTIONS)[number];

export const ACADEMIC_ASSESSMENT_ACTOR_ROLES = [
  "ACADEMIC_ADMIN",
  "FACULTY_COORDINATOR",
  "FACULTY",
] as const;
export type AcademicAssessmentActorRole = (typeof ACADEMIC_ASSESSMENT_ACTOR_ROLES)[number];
