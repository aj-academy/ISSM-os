import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { hasAnyRole, hasModuleAdminFor, isGlobalSuperAdminRole } from "@/types/roles";
import {
  assertCoordinatorAcademicScope,
  assertFacultyAssignmentAccess,
} from "@/server/authz/academic-access";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";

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

export async function assertAttendanceSectionScope(input: {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  facultyAssignmentId?: string | null;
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
  if (input.facultyAssignmentId) {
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
  throw new AppError("FORBIDDEN", "Faculty must mark attendance through an assigned class.");
}

export { isAcademicAdminSession };
