import "server-only";

import { assertCanManageAcademicMapping } from "@/lib/academic/authz";
import { AppError } from "@/lib/errors/app-error";
import { anyScopeMatches } from "@/lib/academic/scope";
import {
  requireActiveUser,
  requireAcademicAdmin,
  requireSuperAdmin,
  type SessionUser,
} from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { hasAnyRole, isGlobalSuperAdminRole, hasModuleAdminFor } from "@/types/roles";
import type { CoordinatorScope, FacultyAssignment, StudentAcademicEnrolment } from "@/types/academic-mapping";

function isAcademicAdminSession(session: SessionUser) {
  return (
    isGlobalSuperAdminRole(session.roles) ||
    hasModuleAdminFor(session.moduleRoles, "ACADEMICS")
  );
}

export async function getActiveStudentEnrolment(studentProfileId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select("*")
    .eq("student_profile_id", studentProfileId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return (data as StudentAcademicEnrolment | null) ?? null;
}

export async function assertStudentHasActiveEnrolment(studentProfileId: string) {
  const enrolment = await getActiveStudentEnrolment(studentProfileId);
  if (!enrolment) {
    throw new AppError("NOT_FOUND", "This student has no active academic enrolment.");
  }
  return enrolment;
}

export async function getFacultyAssignmentsFromSession() {
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: profile } = await supabase
    .from("faculty_profiles")
    .select("id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (!profile) {
    return [] as FacultyAssignment[];
  }
  const { data, error } = await supabase
    .from("faculty_assignments")
    .select("*")
    .eq("faculty_profile_id", profile.id)
    .eq("status", "ACTIVE")
    .order("updated_at", { ascending: false });
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []) as FacultyAssignment[];
}

export async function assertFacultyAssignmentAccess(assignmentId: string) {
  const session = await requireActiveUser();
  if (isAcademicAdminSession(session)) {
    return loadAssignment(assignmentId);
  }
  const assignments = await getFacultyAssignmentsFromSession();
  const match = assignments.find((row) => row.id === assignmentId);
  if (!match) {
    throw new AppError("FORBIDDEN", "You do not have access to this class assignment.");
  }
  return match;
}

export async function assertFacultySectionAccess(input: {
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
}) {
  const session = await requireActiveUser();
  if (isAcademicAdminSession(session)) {
    return;
  }
  const assignments = await getFacultyAssignmentsFromSession();
  const allowed = assignments.some(
    (row) =>
      row.programme_id === input.programmeId &&
      row.batch_id === input.batchId &&
      row.semester_id === input.semesterId &&
      row.section_id === input.sectionId,
  );
  if (!allowed) {
    throw new AppError("FORBIDDEN", "You are not assigned to this class.");
  }
}

export async function assertFacultyStudentAccess(studentProfileId: string) {
  const session = await requireActiveUser();
  if (isAcademicAdminSession(session)) {
    return assertStudentHasActiveEnrolment(studentProfileId);
  }
  const enrolment = await assertStudentHasActiveEnrolment(studentProfileId);
  await assertFacultySectionAccess({
    programmeId: enrolment.programme_id,
    batchId: enrolment.batch_id,
    semesterId: enrolment.semester_id,
    sectionId: enrolment.section_id,
  });
  return enrolment;
}

export async function loadCoordinatorScopes(session: SessionUser): Promise<CoordinatorScope[]> {
  const supabase = await createAuthenticatedServerClient();
  const { data: roleRows } = await supabase
    .from("user_roles")
    .select("id, roles!inner(code)")
    .eq("user_id", session.user.id)
    .eq("status", "ACTIVE");
  const coordinatorRoleIds = (roleRows ?? [])
    .filter((row) => {
      const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      return role?.code === "FACULTY_COORDINATOR";
    })
    .map((row) => row.id);
  if (coordinatorRoleIds.length === 0) {
    return [];
  }
  const { data } = await supabase
    .from("user_role_scopes")
    .select("id, programme_id, batch_id, semester_id, section_id")
    .in("user_role_id", coordinatorRoleIds);
  return (data ?? []).map((row) => ({
    id: row.id,
    programmeId: row.programme_id,
    batchId: row.batch_id,
    semesterId: row.semester_id,
    sectionId: row.section_id,
  }));
}

export async function assertCoordinatorAcademicScope(input: {
  programmeId: string;
  batchId?: string | null;
  semesterId?: string | null;
  sectionId?: string | null;
}) {
  const session = await requireActiveUser();
  if (isAcademicAdminSession(session)) {
    return session;
  }
  if (!hasAnyRole(session.roles, ["FACULTY_COORDINATOR"])) {
    throw new AppError("FORBIDDEN", "Coordinator access is required.");
  }
  const scopes = await loadCoordinatorScopes(session);
  const allowed = anyScopeMatches(scopes, {
    programmeId: input.programmeId,
    batchId: input.batchId ?? "",
    semesterId: input.semesterId ?? "",
    sectionId: input.sectionId ?? "",
  });
  if (!allowed) {
    throw new AppError("FORBIDDEN", "This academic area is outside your coordinator scope.");
  }
  return session;
}

export async function resolveStudentsForAssignment(assignmentId: string) {
  const assignment = await assertFacultyAssignmentAccess(assignmentId);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select("*, student_profiles(id, register_number, full_name, official_email, status)")
    .eq("status", "ACTIVE")
    .eq("programme_id", assignment.programme_id)
    .eq("batch_id", assignment.batch_id)
    .eq("semester_id", assignment.semester_id)
    .eq("section_id", assignment.section_id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return { assignment, students: data ?? [] };
}

export { assertCanManageAcademicMapping };

export async function requireMappingManager() {
  const session = await requireActiveUser();
  assertCanManageAcademicMapping(session.roles);
  return session;
}

export async function requireSuperAdminOrCoordinator() {
  const session = await requireActiveUser();
  if (
    !isAcademicAdminSession(session) &&
    !hasAnyRole(session.roles, ["FACULTY_COORDINATOR"])
  ) {
    throw new AppError("FORBIDDEN");
  }
  return session;
}

async function loadAssignment(assignmentId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("faculty_assignments")
    .select("*")
    .eq("id", assignmentId)
    .maybeSingle();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Faculty assignment was not found.");
  }
  return data as FacultyAssignment;
}

export { requireSuperAdmin, requireAcademicAdmin };
