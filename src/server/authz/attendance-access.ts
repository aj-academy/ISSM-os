import "server-only";

import { classTeacherAssignmentAuthorizesDate } from "@/lib/attendance/class-teacher-access";
import { AppError } from "@/lib/errors/app-error";
import { hasAnyRole, hasModuleAdminFor, isGlobalSuperAdminRole } from "@/types/roles";
import {
  assertCoordinatorAcademicScope,
  assertFacultyAssignmentAccess,
} from "@/server/authz/academic-access";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

function isAcademicAdminSession(session: SessionUser) {
  return (
    isGlobalSuperAdminRole(session.roles) ||
    hasModuleAdminFor(session.moduleRoles, "ACADEMICS")
  );
}

/** Marking / submit / correction-request roles for Academics Attendance. */
export async function requireAttendanceMarker() {
  const session = await requireActiveUser();
  if (
    isAcademicAdminSession(session) ||
    hasAnyRole(session.roles, ["FACULTY_COORDINATOR", "FACULTY"])
  ) {
    return session;
  }
  throw new AppError("FORBIDDEN", "You cannot mark academic attendance.");
}

/** Post-submit correction approval: FACULTY_COORDINATOR (in scope) or Academic MODULE_ADMIN. */
export async function requireAttendanceCorrectionReviewer() {
  const session = await requireActiveUser();
  if (isAcademicAdminSession(session) || hasAnyRole(session.roles, ["FACULTY_COORDINATOR"])) {
    return session;
  }
  throw new AppError("FORBIDDEN", "Only Faculty Coordinators can review attendance corrections.");
}

/** Coordinator / Academic admin oversight (college leave, session overview). */
export async function requireAttendanceOversight() {
  return requireAttendanceCorrectionReviewer();
}

type ClassTeacherRow = {
  id: string;
  section_id: string;
  status: string;
  effective_from: string;
  effective_to: string | null;
  sections:
    | { batch_id?: string; semester_id?: string; batches?: { programme_id?: string } | { programme_id?: string }[] | null }
    | { batch_id?: string; semester_id?: string; batches?: { programme_id?: string } | { programme_id?: string }[] | null }[]
    | null;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

export async function findAuthorizedClassTeacherAssignment(input: {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  attendanceDate: string;
  classTeacherAssignmentId?: string | null;
}) {
  const session = await requireActiveUser();
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  if (!timeZone) {
    throw new AppError("VALIDATION_ERROR", "Institution timezone is required to resolve attendance dates.");
  }
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("section_class_teacher_assignments")
    .select(
      "id, section_id, status, effective_from, effective_to, sections!inner(batch_id, semester_id, batches!inner(programme_id))",
    )
    .eq("faculty_user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .eq("section_id", input.sectionId)
    .eq("status", "ACTIVE");
  if (input.classTeacherAssignmentId) {
    query = query.eq("id", input.classTeacherAssignmentId);
  }
  const { data, error } = await query.limit(5);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  for (const row of (data ?? []) as ClassTeacherRow[]) {
    const section = one(row.sections);
    const batch = one(section?.batches ?? null);
    if (!section || section.batch_id !== input.batchId || section.semester_id !== input.semesterId) {
      continue;
    }
    if (batch?.programme_id !== input.programmeId) continue;
    if (
      classTeacherAssignmentAuthorizesDate({
        status: row.status,
        effectiveFrom: row.effective_from,
        effectiveTo: row.effective_to,
        attendanceDate: input.attendanceDate,
        timeZone,
      })
    ) {
      return { id: row.id };
    }
  }
  return null;
}

export async function assertAttendanceSectionScope(input: {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  attendanceDate: string;
  mode: "TWICE_DAILY" | "PERIOD_WISE";
  facultyAssignmentId?: string | null;
  classTeacherAssignmentId?: string | null;
}) {
  const session = await requireAttendanceMarker();
  if (isAcademicAdminSession(session)) {
    return session;
  }
  if (hasAnyRole(session.roles, ["FACULTY_COORDINATOR"])) {
    await assertCoordinatorAcademicScope({
      programmeId: input.programmeId,
      batchId: input.batchId,
      semesterId: input.semesterId,
      sectionId: input.sectionId,
    });
    return session;
  }
  if (input.mode === "PERIOD_WISE") {
    if (!input.facultyAssignmentId) {
      throw new AppError("FORBIDDEN", "Faculty must mark attendance through an assigned class.");
    }
    const assignment = await assertFacultyAssignmentAccess(input.facultyAssignmentId);
    if (
      assignment.programme_id !== input.programmeId ||
      assignment.batch_id !== input.batchId ||
      assignment.semester_id !== input.semesterId ||
      assignment.section_id !== input.sectionId
    ) {
      throw new AppError("FORBIDDEN", "You do not have access to this class assignment.");
    }
    return session;
  }
  if (input.facultyAssignmentId) {
    try {
      const assignment = await assertFacultyAssignmentAccess(input.facultyAssignmentId);
      if (
        assignment.programme_id === input.programmeId &&
        assignment.batch_id === input.batchId &&
        assignment.semester_id === input.semesterId &&
        assignment.section_id === input.sectionId
      ) {
        return session;
      }
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== "FORBIDDEN") throw error;
    }
  }
  const classTeacher = await findAuthorizedClassTeacherAssignment(input);
  if (!classTeacher) {
    throw new AppError("FORBIDDEN", "Faculty must mark attendance through an assigned class.");
  }
  if (input.classTeacherAssignmentId && input.classTeacherAssignmentId !== classTeacher.id) {
    throw new AppError("FORBIDDEN", "You do not have access to this class assignment.");
  }
  return session;
}

export { isAcademicAdminSession };
