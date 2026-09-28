import type { FacultyAssignment } from "@/types/academic-mapping";

export type FacultySubjectTarget = {
  institutionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId: string;
};

export type FacultyAccessProfile = {
  id: string;
  institution_id: string;
  status: string;
};

export type FacultyAccessAssignment = Pick<
  FacultyAssignment,
  | "id"
  | "institution_id"
  | "faculty_profile_id"
  | "subject_id"
  | "programme_id"
  | "batch_id"
  | "semester_id"
  | "section_id"
  | "status"
  | "effective_from"
  | "effective_to"
>;

const CIVIL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isCivilDate(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const match = CIVIL_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** effective_from and effective_to are both inclusive; a null effective_to is open-ended. */
export function isAssignmentEffectiveOn(
  assignment: Pick<FacultyAssignment, "effective_from" | "effective_to">,
  date: string,
) {
  if (!isCivilDate(date) || !isCivilDate(assignment.effective_from)) {
    return false;
  }
  if (assignment.effective_from > date) {
    return false;
  }
  if (assignment.effective_to === null) {
    return true;
  }
  return isCivilDate(assignment.effective_to) && date <= assignment.effective_to;
}

export function facultyAssignmentGrantsSubjectAccess(
  profile: FacultyAccessProfile,
  assignment: FacultyAccessAssignment,
  target: FacultySubjectTarget,
  date: string,
) {
  return (
    profile.status === "ACTIVE" &&
    profile.institution_id === target.institutionId &&
    assignment.faculty_profile_id === profile.id &&
    assignment.status === "ACTIVE" &&
    assignment.institution_id === target.institutionId &&
    assignment.programme_id === target.programmeId &&
    assignment.batch_id === target.batchId &&
    assignment.semester_id === target.semesterId &&
    assignment.section_id === target.sectionId &&
    assignment.subject_id === target.subjectId &&
    isAssignmentEffectiveOn(assignment, date)
  );
}

export function findFacultySubjectAssignment<T extends FacultyAccessAssignment>(
  profile: FacultyAccessProfile,
  assignments: T[],
  target: FacultySubjectTarget,
  date: string,
): T | null {
  return (
    assignments.find((assignment) =>
      facultyAssignmentGrantsSubjectAccess(profile, assignment, target, date),
    ) ?? null
  );
}
