"use server";

import { isLocalDemoRecordId } from "@/lib/academic/local-demo";
import { isMarksDemoId } from "@/lib/academic/marks-demo-fixtures";
import { toSafeClientError } from "@/lib/errors/app-error";
import type { AssessmentDetail, AssessmentWorkspaceRole } from "@/lib/academic/assessment-ui";
import type { MarksWorkspaceRole } from "@/lib/academic/marks-ui";
import type { RoleCode } from "@/types/roles";
import { hasAnyRole } from "@/types/roles";
import { assertFacultyStudentAccess } from "@/server/authz/academic-access";
import { requireActiveUser } from "@/server/authz/require-user";
import {
  getAcademicAssessmentService,
  getFacultyAssessmentService,
} from "@/server/services/academic-assessments/service";
import { listStudentEnrolments } from "@/server/services/academic-mapping/enrolments";
import { getFacultyById } from "@/server/services/faculty-management/faculty";
import { loadMarksDetailPage } from "@/server/services/academic-marks/workspace";
import {
  getStudentPublishedResult,
  type StudentPublishedResult,
} from "@/server/services/academic-marks/service";
import { getStudentById } from "@/server/services/student-management/students";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { isAcademicAdminSession } from "@/server/authz/academic-access";
import {
  STUDENT_STATUS_LABELS,
  type FacultyProfile,
  type StudentProfile,
} from "@/types/people";

export type AcademicModalLoadResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string };

function fail(error: unknown, fallback: string): AcademicModalLoadResult<never> {
  const safe = toSafeClientError(error);
  return { ok: false, message: safe.message || fallback };
}

export type StudentProfileModalData = {
  student: StudentProfile;
  statusLabel: string;
};

export async function loadStudentProfileModalAction(
  id: string,
): Promise<AcademicModalLoadResult<StudentProfileModalData>> {
  try {
    const session = await requireActiveUser();
    if (isAcademicAdminSession(session)) {
      const student = await getStudentById(id);
      return {
        ok: true,
        data: {
          student,
          statusLabel: STUDENT_STATUS_LABELS[student.status] ?? student.status,
        },
      };
    }
    // Faculty / class teacher / mentor — scoped access only.
    await assertFacultyStudentAccess(id);
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("student_profiles")
      .select(
        "id, institution_id, user_id, register_number, full_name, official_email, mobile, status, created_at, updated_at",
      )
      .eq("id", id)
      .eq("institution_id", session.user.institution_id)
      .maybeSingle();
    if (error || !data) {
      return { ok: false, message: "Unable to load this record." };
    }
    const student = data as unknown as StudentProfile;
    return {
      ok: true,
      data: {
        student,
        statusLabel: STUDENT_STATUS_LABELS[student.status] ?? student.status,
      },
    };
  } catch (error) {
    return fail(error, "Unable to load this record.");
  }
}

export type StudentAcademicModalData = {
  student: StudentProfile;
  enrolments: Array<Record<string, unknown>>;
};

export async function loadStudentAcademicModalAction(
  id: string,
): Promise<AcademicModalLoadResult<StudentAcademicModalData>> {
  try {
    const student = await getStudentById(id);
    const enrolments = (await listStudentEnrolments(id)) as Array<Record<string, unknown>>;
    return { ok: true, data: { student, enrolments } };
  } catch (error) {
    return fail(error, "Unable to load this record.");
  }
}

export type FacultyProfileModalData = {
  faculty: FacultyProfile;
};

export async function loadFacultyProfileModalAction(
  id: string,
): Promise<AcademicModalLoadResult<FacultyProfileModalData>> {
  try {
    const faculty = await getFacultyById(id);
    return { ok: true, data: { faculty } };
  } catch (error) {
    return fail(error, "Unable to load this record.");
  }
}

function resolveAssessmentRole(roles: RoleCode[]): AssessmentWorkspaceRole | null {
  if (hasAnyRole(roles, ["SUPER_ADMIN", "MODULE_ADMIN", "GLOBAL_SUPER_ADMIN"])) return "ACADEMIC_ADMIN";
  if (hasAnyRole(roles, ["FACULTY_COORDINATOR"])) return "FACULTY_COORDINATOR";
  if (hasAnyRole(roles, ["FACULTY"])) return "FACULTY";
  return null;
}

export async function loadAssessmentDetailModalAction(
  id: string,
): Promise<AcademicModalLoadResult<{ assessment: AssessmentDetail; role: AssessmentWorkspaceRole }>> {
  try {
    const session = await requireActiveUser();
    const role = resolveAssessmentRole(session.roles);
    if (!role) {
      return { ok: false, message: "You are not allowed to view this assessment here." };
    }
    const result =
      role === "FACULTY"
        ? await getFacultyAssessmentService().getMyAssessment(id)
        : await getAcademicAssessmentService().getAssessment(id);
    if (!result.assessment) {
      return { ok: false, message: "Unable to load this record." };
    }
    return { ok: true, data: { assessment: result.assessment, role } };
  } catch (error) {
    return fail(error, "Unable to load this record.");
  }
}

function resolveMarksRole(roles: RoleCode[]): MarksWorkspaceRole | null {
  if (hasAnyRole(roles, ["SUPER_ADMIN", "MODULE_ADMIN", "GLOBAL_SUPER_ADMIN"])) return "ACADEMIC_ADMIN";
  if (hasAnyRole(roles, ["FACULTY_COORDINATOR"])) return "FACULTY_COORDINATOR";
  if (hasAnyRole(roles, ["FACULTY"])) return "FACULTY";
  return null;
}

export async function loadMarksWorkspaceModalAction(assessmentId: string) {
  try {
    if (isLocalDemoRecordId(assessmentId) || isMarksDemoId(assessmentId)) {
      return {
        ok: false as const,
        message: "Demo rows are display-only. Marks mutations are blocked in local preview.",
      };
    }
    const session = await requireActiveUser();
    const role = resolveMarksRole(session.roles);
    if (!role) {
      return { ok: false as const, message: "You are not allowed to open marks for this assessment." };
    }
    const data = await loadMarksDetailPage(session, role, assessmentId);
    if (data.loadError || !data.assessment) {
      return { ok: false as const, message: data.loadError ?? "Unable to load this record." };
    }
    return { ok: true as const, data };
  } catch (error) {
    return fail(error, "Unable to load this record.");
  }
}

export async function loadStudentResultModalAction(
  assessmentId: string,
): Promise<AcademicModalLoadResult<StudentPublishedResult>> {
  try {
    const result = await getStudentPublishedResult(assessmentId);
    if (!result) {
      return { ok: false, message: "Published result is not available." };
    }
    return { ok: true, data: result };
  } catch (error) {
    return fail(error, "Unable to load this record.");
  }
}
