import { AppError } from "@/lib/errors/app-error";
import {
  ACADEMIC_ASSESSMENT_IMMUTABLE_SCOPE_FIELDS,
  ACADEMIC_ASSESSMENT_STATUSES,
  ACADEMIC_ASSESSMENT_TYPES,
  STUDENT_VISIBLE_ACADEMIC_ASSESSMENT_STATUSES,
  type AcademicAssessment,
  type AcademicAssessmentAction,
  type AcademicAssessmentActorRole,
  type AcademicAssessmentAuditAction,
  type AcademicAssessmentScopeField,
  type AcademicAssessmentStatus,
  type AcademicAssessmentType,
} from "@/types/academic-assessments";

export const ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS: Record<
  AcademicAssessmentStatus,
  readonly AcademicAssessmentStatus[]
> = {
  DRAFT: ["SCHEDULED", "CANCELLED"],
  SCHEDULED: ["SCHEDULED", "COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

/** CREATE has no source status; every other action names the statuses it may start from. */
export const ACADEMIC_ASSESSMENT_ACTION_RULES: Record<
  AcademicAssessmentAction,
  { from: readonly AcademicAssessmentStatus[]; to: AcademicAssessmentStatus }
> = {
  CREATE: { from: [], to: "DRAFT" },
  UPDATE_DRAFT: { from: ["DRAFT"], to: "DRAFT" },
  SCHEDULE: { from: ["DRAFT"], to: "SCHEDULED" },
  RESCHEDULE: { from: ["SCHEDULED"], to: "SCHEDULED" },
  COMPLETE: { from: ["SCHEDULED"], to: "COMPLETED" },
  CANCEL: { from: ["DRAFT", "SCHEDULED"], to: "CANCELLED" },
};

export const ACADEMIC_ASSESSMENT_AUDIT_ACTION: Record<
  AcademicAssessmentAction,
  AcademicAssessmentAuditAction
> = {
  CREATE: "ASSESSMENT_CREATE",
  UPDATE_DRAFT: "ASSESSMENT_UPDATE",
  SCHEDULE: "ASSESSMENT_SCHEDULE",
  RESCHEDULE: "ASSESSMENT_RESCHEDULE",
  COMPLETE: "ASSESSMENT_COMPLETE",
  CANCEL: "ASSESSMENT_CANCEL",
};

export const ACADEMIC_ASSESSMENT_ACTION_ROLES: Record<
  AcademicAssessmentAction,
  readonly AcademicAssessmentActorRole[]
> = {
  CREATE: ["ACADEMIC_ADMIN", "FACULTY_COORDINATOR", "FACULTY"],
  UPDATE_DRAFT: ["ACADEMIC_ADMIN", "FACULTY_COORDINATOR", "FACULTY"],
  SCHEDULE: ["ACADEMIC_ADMIN", "FACULTY_COORDINATOR", "FACULTY"],
  RESCHEDULE: ["ACADEMIC_ADMIN", "FACULTY_COORDINATOR", "FACULTY"],
  COMPLETE: ["ACADEMIC_ADMIN", "FACULTY_COORDINATOR", "FACULTY"],
  CANCEL: ["ACADEMIC_ADMIN", "FACULTY_COORDINATOR"],
};

export function isAcademicAssessmentStatus(value: unknown): value is AcademicAssessmentStatus {
  return (
    typeof value === "string" &&
    (ACADEMIC_ASSESSMENT_STATUSES as readonly string[]).includes(value)
  );
}

export function isAcademicAssessmentType(value: unknown): value is AcademicAssessmentType {
  return (
    typeof value === "string" && (ACADEMIC_ASSESSMENT_TYPES as readonly string[]).includes(value)
  );
}

export function isTerminalAcademicAssessmentStatus(status: AcademicAssessmentStatus) {
  return ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS[status].length === 0;
}

export function canTransitionAcademicAssessment(from: unknown, to: unknown) {
  if (!isAcademicAssessmentStatus(from) || !isAcademicAssessmentStatus(to)) {
    return false;
  }
  return ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS[from].includes(to);
}

function normalizeReason(reason: string | null | undefined) {
  const trimmed = reason?.trim() ?? "";
  return trimmed.length === 0 ? null : trimmed;
}

/** CANCELLED requires a reason; every other status must carry none. */
export function assertCancellationReasonForStatus(
  status: AcademicAssessmentStatus,
  reason: string | null | undefined,
) {
  const normalized = normalizeReason(reason);
  if (status === "CANCELLED" && normalized === null) {
    throw new AppError("VALIDATION_ERROR", "A cancellation reason is required.");
  }
  if (status !== "CANCELLED" && normalized !== null) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A cancellation reason is only allowed on a cancelled assessment.",
    );
  }
  return normalized;
}

export function assertCanTransitionAcademicAssessment(
  from: unknown,
  to: unknown,
  options: { cancellationReason?: string | null } = {},
) {
  if (!isAcademicAssessmentStatus(from) || !isAcademicAssessmentStatus(to)) {
    throw new AppError("VALIDATION_ERROR", "Unknown assessment status.");
  }
  if (!canTransitionAcademicAssessment(from, to)) {
    throw new AppError("VALIDATION_ERROR", `Cannot change a ${from} assessment to ${to}.`);
  }
  return assertCancellationReasonForStatus(to, options.cancellationReason);
}

export function academicAssessmentActionAllowedForRole(
  action: AcademicAssessmentAction,
  role: AcademicAssessmentActorRole,
) {
  return ACADEMIC_ASSESSMENT_ACTION_ROLES[action].includes(role);
}

export function assertAcademicAssessmentActionAllowedForRole(
  action: AcademicAssessmentAction,
  role: AcademicAssessmentActorRole,
) {
  if (!academicAssessmentActionAllowedForRole(action, role)) {
    throw new AppError("FORBIDDEN", "You cannot perform this assessment action.");
  }
}

/** Validates the action against the current status and returns the resulting status. */
export function assertAcademicAssessmentActionFromStatus(
  action: AcademicAssessmentAction,
  current: unknown,
) {
  const rule = ACADEMIC_ASSESSMENT_ACTION_RULES[action];
  if (action === "CREATE") {
    return rule.to;
  }
  if (!isAcademicAssessmentStatus(current)) {
    throw new AppError("VALIDATION_ERROR", "Unknown assessment status.");
  }
  if (!rule.from.includes(current)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `This action is not allowed on a ${current} assessment.`,
    );
  }
  return rule.to;
}

export function isAcademicAssessmentVisibleToStudentStatus(status: unknown) {
  return (
    isAcademicAssessmentStatus(status) &&
    (STUDENT_VISIBLE_ACADEMIC_ASSESSMENT_STATUSES as readonly string[]).includes(status)
  );
}

/**
 * student_visible_at is stamped once, on the first DRAFT -> SCHEDULED, and is
 * never cleared. A draft cancelled before scheduling keeps it null.
 */
export function nextStudentVisibleAt(
  action: AcademicAssessmentAction,
  current: string | null,
  nowIso: string,
) {
  if (current !== null) {
    return current;
  }
  return action === "SCHEDULE" ? nowIso : null;
}

export function isAcademicAssessmentShownToStudents(
  assessment: Pick<AcademicAssessment, "status" | "student_visible_at">,
) {
  return (
    isAcademicAssessmentVisibleToStudentStatus(assessment.status) &&
    assessment.student_visible_at !== null
  );
}

export function assertAcademicAssessmentScopeUnchanged(
  existing: Pick<AcademicAssessment, AcademicAssessmentScopeField>,
  proposed: Partial<Record<AcademicAssessmentScopeField, unknown>>,
) {
  for (const field of ACADEMIC_ASSESSMENT_IMMUTABLE_SCOPE_FIELDS) {
    if (field in proposed && proposed[field] !== existing[field]) {
      throw new AppError(
        "VALIDATION_ERROR",
        "An assessment's academic scope cannot be changed after creation.",
      );
    }
  }
}

export type StudentAssessmentViewer = {
  institution_id: string;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  enrolment_status: string;
  student_profile_status: string;
};

/** Live roster rule: ACTIVE enrolment + ACTIVE student profile in the exact section. */
export function isAcademicAssessmentVisibleToStudent(
  assessment: Pick<
    AcademicAssessment,
    | "institution_id"
    | "programme_id"
    | "batch_id"
    | "semester_id"
    | "section_id"
    | "status"
    | "student_visible_at"
  >,
  viewer: StudentAssessmentViewer,
) {
  return (
    viewer.enrolment_status === "ACTIVE" &&
    viewer.student_profile_status === "ACTIVE" &&
    isAcademicAssessmentShownToStudents(assessment) &&
    assessment.institution_id === viewer.institution_id &&
    assessment.programme_id === viewer.programme_id &&
    assessment.batch_id === viewer.batch_id &&
    assessment.semester_id === viewer.semester_id &&
    assessment.section_id === viewer.section_id
  );
}
