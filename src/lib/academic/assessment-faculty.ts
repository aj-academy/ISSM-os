import {
  validateCreateAssessmentForm,
  validateDraftAssessmentForm,
  validateRescheduleForm,
  type AssessmentFormErrors,
  type AssessmentFormResult,
  type AssessmentFormValues,
  type AssessmentScheduleValues,
  type AssessmentScopeOptions,
  type AssessmentScopeSelection,
} from "@/lib/academic/assessment-form";
import {
  isAssignmentEffectiveOn,
  isCivilDate,
  type FacultyAccessProfile,
} from "@/lib/academic/faculty-access";
import type { AssessmentListFilters } from "@/lib/academic/assessment-ui";
import type {
  CreateAcademicAssessmentInput,
  RescheduleAcademicAssessmentInput,
  UpdateDraftAcademicAssessmentInput,
} from "@/lib/validation/academic-assessments";

/** Display-ready teaching assignment; the only source of Faculty assessment scope. */
export type FacultyAssessmentAssignment = AssessmentScopeSelection & {
  id: string;
  subjectLabel: string;
  programmeLabel: string;
  batchLabel: string;
  semesterLabel: string;
  sectionLabel: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};

type Embedded = { name?: string | null; code?: string | null } | null;

/** Row shape of the read-only faculty_assignments query with master labels embedded. */
export type FacultyAssignmentRow = {
  id: string;
  institution_id: string;
  faculty_profile_id: string;
  programme_id: string;
  batch_id: string;
  semester_id: string;
  section_id: string;
  subject_id: string;
  status: string;
  effective_from: string;
  effective_to: string | null;
  subjects?: Embedded | Embedded[];
  programmes?: Embedded | Embedded[];
  batches?: Embedded | Embedded[];
  semesters?: Embedded | Embedded[];
  sections?: Embedded | Embedded[];
};

export type FacultyAssessmentAccess =
  | { state: "NO_PROFILE" }
  | { state: "INACTIVE_PROFILE" }
  | { state: "NO_ASSIGNMENTS" }
  | { state: "READY"; assignments: FacultyAssessmentAssignment[] };

export const FACULTY_ACCESS_MESSAGES: Record<
  Exclude<FacultyAssessmentAccess["state"], "READY">,
  string
> = {
  NO_PROFILE: "Your faculty profile has not been set up yet. Contact the academic office.",
  INACTIVE_PROFILE: "Your faculty profile is inactive. Contact the academic office to reactivate it.",
  NO_ASSIGNMENTS:
    "You have no current teaching assignments. Assessments become available once a subject and section are assigned to you.",
};

/** Null when access is READY or not yet known; otherwise the reason the workspace is unavailable. */
export function facultyAccessNotice(access: FacultyAssessmentAccess | null) {
  return access && access.state !== "READY" ? FACULTY_ACCESS_MESSAGES[access.state] : null;
}

export function facultyAssignmentsOf(access: FacultyAssessmentAccess | null) {
  return access?.state === "READY" ? access.assignments : [];
}

function embedded(value: Embedded | Embedded[] | undefined) {
  const row = Array.isArray(value) ? value[0] : value;
  return row ?? null;
}

function nameOf(value: Embedded | Embedded[] | undefined) {
  return embedded(value)?.name?.trim() || "—";
}

function codeAndName(value: Embedded | Embedded[] | undefined) {
  const row = embedded(value);
  const name = row?.name?.trim();
  const code = row?.code?.trim();
  if (code && name) return `${code} — ${name}`;
  return name || code || "—";
}

/**
 * Mirrors assertFacultySubjectAccess: ACTIVE profile, ACTIVE assignment in the
 * profile's institution with valid dates. Assignments that ended before today
 * are dropped; ones starting later remain, since an assessment may be dated then.
 * Without a valid `today`, only open-ended assignments survive (fail closed).
 */
export function resolveFacultyAssessmentAccess(
  profile: FacultyAccessProfile | null,
  rows: readonly FacultyAssignmentRow[],
  today: string,
): FacultyAssessmentAccess {
  if (!profile) return { state: "NO_PROFILE" };
  if (profile.status !== "ACTIVE") return { state: "INACTIVE_PROFILE" };
  const assignments = rows
    .filter(
      (row) =>
        row.faculty_profile_id === profile.id &&
        row.status === "ACTIVE" &&
        row.institution_id === profile.institution_id &&
        isCivilDate(row.effective_from) &&
        (row.effective_to === null ||
          (isCivilDate(row.effective_to) &&
            row.effective_to >= row.effective_from &&
            isCivilDate(today) &&
            row.effective_to >= today)),
    )
    .map<FacultyAssessmentAssignment>((row) => ({
      id: row.id,
      programmeId: row.programme_id,
      batchId: row.batch_id,
      semesterId: row.semester_id,
      sectionId: row.section_id,
      subjectId: row.subject_id,
      subjectLabel: codeAndName(row.subjects),
      programmeLabel: codeAndName(row.programmes),
      batchLabel: nameOf(row.batches),
      semesterLabel: nameOf(row.semesters),
      sectionLabel: nameOf(row.sections),
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
    }))
    .sort((a, b) => facultyAssignmentLabel(a).localeCompare(facultyAssignmentLabel(b)));
  return assignments.length === 0 ? { state: "NO_ASSIGNMENTS" } : { state: "READY", assignments };
}

export function facultyAssignmentClassLabel(
  assignment: Pick<FacultyAssessmentAssignment, "programmeLabel" | "batchLabel" | "semesterLabel" | "sectionLabel">,
) {
  return `${assignment.programmeLabel} · ${assignment.batchLabel} · ${assignment.semesterLabel} · Section ${assignment.sectionLabel}`;
}

export function facultyAssignmentLabel(assignment: FacultyAssessmentAssignment) {
  return `${assignment.subjectLabel} — ${facultyAssignmentClassLabel(assignment)}`;
}

export function facultyAssignmentWindowLabel(
  assignment: Pick<FacultyAssessmentAssignment, "effectiveFrom" | "effectiveTo">,
) {
  return assignment.effectiveTo
    ? `from ${assignment.effectiveFrom} to ${assignment.effectiveTo}`
    : `from ${assignment.effectiveFrom} onwards`;
}

export function facultyAssignmentScope(assignment: FacultyAssessmentAssignment): AssessmentScopeSelection {
  return {
    programmeId: assignment.programmeId,
    batchId: assignment.batchId,
    semesterId: assignment.semesterId,
    sectionId: assignment.sectionId,
    subjectId: assignment.subjectId,
  };
}

/** Exact five-field match; a partial match (e.g. same subject, other section) is not access. */
export function findFacultyAssignmentForScope(
  assignments: readonly FacultyAssessmentAssignment[],
  scope: AssessmentScopeSelection,
) {
  return (
    assignments.find(
      (assignment) =>
        assignment.programmeId === scope.programmeId &&
        assignment.batchId === scope.batchId &&
        assignment.semesterId === scope.semesterId &&
        assignment.sectionId === scope.sectionId &&
        assignment.subjectId === scope.subjectId,
    ) ?? null
  );
}

export const FACULTY_NOT_ASSIGNED_MESSAGE = "You are not assigned to this subject and section.";

/** Null when the assignment covers the civil date; an invalid date is left to schedule validation. */
export function facultyAssignmentDateError(
  assignment: FacultyAssessmentAssignment | null,
  civilDate: string,
) {
  if (!assignment) return FACULTY_NOT_ASSIGNED_MESSAGE;
  if (!isCivilDate(civilDate)) return null;
  const covered = isAssignmentEffectiveOn(
    { effective_from: assignment.effectiveFrom, effective_to: assignment.effectiveTo },
    civilDate,
  );
  return covered
    ? null
    : `Your assignment for this class is valid ${facultyAssignmentWindowLabel(assignment)}. Choose a date within that period.`;
}

/** Filter options limited to the Faculty member's own subjects and sections. */
export function facultyAssessmentScopeOptions(
  assignments: readonly FacultyAssessmentAssignment[],
): AssessmentScopeOptions {
  const unique = <T extends { id: string; label: string }>(rows: T[]) =>
    [...new Map(rows.map((row) => [row.id, row])).values()].sort((a, b) =>
      a.label.localeCompare(b.label),
    );
  return {
    programmes: unique(assignments.map((a) => ({ id: a.programmeId, label: a.programmeLabel }))),
    batches: unique(
      assignments.map((a) => ({ id: a.batchId, label: a.batchLabel, programmeId: a.programmeId })),
    ),
    semesters: unique(
      assignments.map((a) => ({ id: a.semesterId, label: a.semesterLabel, programmeId: a.programmeId })),
    ),
    sections: unique(
      assignments.map((a) => ({
        id: a.sectionId,
        label: facultyAssignmentClassLabel(a),
        batchId: a.batchId,
        semesterId: a.semesterId,
      })),
    ),
    subjects: unique(
      assignments.map((a) => ({
        id: a.subjectId,
        label: a.subjectLabel,
        programmeId: a.programmeId,
        semesterId: a.semesterId,
      })),
    ),
  };
}

export const FACULTY_FILTER_OUT_OF_SCOPE_MESSAGE =
  "Choose a subject and section from your teaching assignments.";

/**
 * Faculty filter only by their own subjects and sections. Programme, batch and
 * semester are dropped, and a subject/section outside the assignments is rejected.
 */
export function restrictFacultyAssessmentFilters(
  filters: AssessmentListFilters,
  assignments: readonly FacultyAssessmentAssignment[],
): { filters: AssessmentListFilters; error: string | null } {
  const restricted: AssessmentListFilters = { ...filters, programmeId: "", batchId: "", semesterId: "" };
  const outside =
    (restricted.subjectId !== "" && !assignments.some((a) => a.subjectId === restricted.subjectId)) ||
    (restricted.sectionId !== "" && !assignments.some((a) => a.sectionId === restricted.sectionId));
  return { filters: restricted, error: outside ? FACULTY_FILTER_OUT_OF_SCOPE_MESSAGE : null };
}

/** Faculty picks one assignment, so per-field scope errors collapse into a single "scope" error. */
const SCOPE_FIELDS = ["programmeId", "batchId", "semesterId", "sectionId", "subjectId"] as const;

function withAssignmentChecks<T>(
  result: AssessmentFormResult<T>,
  assignment: FacultyAssessmentAssignment | null,
  startDate: string,
  scopeError: boolean,
): AssessmentFormResult<T> {
  const errors: AssessmentFormErrors = result.ok ? {} : { ...result.errors };
  if (!assignment) {
    errors[scopeError ? "scope" : "form"] = scopeError
      ? "Select one of your teaching assignments."
      : FACULTY_NOT_ASSIGNED_MESSAGE;
  } else if (!errors.startDate) {
    const dateError = facultyAssignmentDateError(assignment, startDate);
    if (dateError) errors.startDate = dateError;
  }
  if (result.ok && Object.keys(errors).length === 0) return result;
  if (Object.keys(errors).length === 0) errors.form = "Check the assessment details and try again.";
  return { ok: false, errors };
}

/** Create: the scope must be one of the Faculty member's assignments, valid on the start date. */
export function validateFacultyCreateAssessmentForm(
  values: AssessmentFormValues,
  assignments: readonly FacultyAssessmentAssignment[],
): AssessmentFormResult<CreateAcademicAssessmentInput> {
  const assignment = findFacultyAssignmentForScope(assignments, values);
  const result = validateCreateAssessmentForm(values);
  if (result.ok) return withAssignmentChecks(result, assignment, values.startDate, true);
  const errors: AssessmentFormErrors = Object.fromEntries(
    Object.entries(result.errors).filter(([key]) => !(SCOPE_FIELDS as readonly string[]).includes(key)),
  );
  return withAssignmentChecks({ ok: false, errors }, assignment, values.startDate, true);
}

/** Draft edit: the (immutable) scope's assignment must cover the new start date. */
export function validateFacultyDraftAssessmentForm(
  id: string,
  values: Omit<AssessmentFormValues, keyof AssessmentScopeSelection>,
  assignment: FacultyAssessmentAssignment | null,
): AssessmentFormResult<UpdateDraftAcademicAssessmentInput> {
  return withAssignmentChecks(validateDraftAssessmentForm(id, values), assignment, values.startDate, false);
}

/** Reschedule: Faculty access is evaluated against the NEW start date. */
export function validateFacultyRescheduleForm(
  id: string,
  values: AssessmentScheduleValues,
  assignment: FacultyAssessmentAssignment | null,
): AssessmentFormResult<RescheduleAcademicAssessmentInput> {
  return withAssignmentChecks(validateRescheduleForm(id, values), assignment, values.startDate, false);
}
