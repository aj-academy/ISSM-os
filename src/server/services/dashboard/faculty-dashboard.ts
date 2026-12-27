import "server-only";

import {
  classPlacementKey,
  mappedStudentCountFromAssignments,
  uniqueCount,
} from "@/lib/dashboard/aggregates";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { nameOf } from "@/server/services/dashboard/counts";
import {
  emptyAcademicOpsSnapshot,
  loadAcademicOpsSnapshot,
} from "@/server/services/dashboard/academic-ops";
import {
  emptyTodaysClasses,
  loadOwnFacultyTodaysClassesMetric,
} from "@/server/services/dashboard/todays-classes";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type { FacultyDashboardDto, FacultyInterviewAssignmentDto } from "@/types/dashboard";

function assignmentScopeOrFilter(
  assignments: Array<{
    programme_id: string;
    batch_id: string;
    semester_id: string;
    section_id: string;
  }>,
) {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const row of assignments) {
    const key = classPlacementKey({
      programmeId: row.programme_id,
      batchId: row.batch_id,
      semesterId: row.semester_id,
      sectionId: row.section_id,
    });
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(
      `and(programme_id.eq.${row.programme_id},batch_id.eq.${row.batch_id},semester_id.eq.${row.semester_id},section_id.eq.${row.section_id})`,
    );
  }
  return parts.join(",");
}

async function loadFacultyInterviews(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
): Promise<{ interviews: FacultyInterviewAssignmentDto[]; institutionTimezone: string | null }> {
  const [institutionTimezone, rpcResult] = await Promise.all([
    getInstitutionTimezone(institutionId),
    supabase.rpc("list_my_faculty_interview_assignments"),
  ]);
  const { data, error } = rpcResult;
  if (error) {
    if (error.code === "PGRST202" || /does not exist|42883/i.test(error.message ?? "")) {
      return { interviews: [], institutionTimezone };
    }
    throw new AppError("INTERNAL_ERROR");
  }
  const interviewRows = (data ?? []) as Array<{
    interview_id?: string;
    scheduled_at?: string;
    duration_minutes?: number;
    status?: string;
    meeting_link?: string | null;
    application_number?: string;
    programme_name?: string | null;
  }>;
  const interviews = interviewRows.flatMap((record) => {
    if (!record.interview_id || !record.scheduled_at || !record.application_number) return [];
    return [
      {
        interviewId: record.interview_id,
        scheduledAt: record.scheduled_at,
        durationMinutes: record.duration_minutes ?? 0,
        status: record.status ?? "SCHEDULED",
        meetingLink: record.meeting_link ?? null,
        applicationNumber: record.application_number,
        programmeName: record.programme_name ?? null,
      },
    ];
  });
  return { interviews, institutionTimezone };
}

export async function getFacultyDashboard(): Promise<FacultyDashboardDto> {
  if (!isPublicSupabaseConfigured()) {
    return emptyFacultyDashboard();
  }
  const session = await requireRole(["FACULTY"]);
  let campusId: string | null = null;
  if (session.activeCampusIds?.length === 1) {
    campusId = session.activeCampusIds[0] ?? null;
  } else if ((session.activeCampusIds?.length ?? 0) > 1) {
    try {
      campusId = await resolveActorCampusIdForSession(session);
    } catch {
      const todaysClasses = await loadOwnFacultyTodaysClassesMetric(session.user.institution_id);
      return { ...emptyFacultyDashboard(), todaysClasses };
    }
  }
  const supabase = await createAuthenticatedServerClient();
  const [{ data: profile }, assigned] = await Promise.all([
    supabase
      .from("faculty_profiles")
      .select("id")
      .eq("user_id", session.user.id)
      .maybeSingle(),
    loadFacultyInterviews(supabase, session.user.institution_id),
  ]);
  if (!profile) {
    const todaysClasses = await loadOwnFacultyTodaysClassesMetric(session.user.institution_id);
    return { ...emptyFacultyDashboard(), ...assigned, todaysClasses };
  }

  let classesQuery = supabase
    .from("faculty_assignments")
    .select(
      campusId
        ? "id, subject_id, section_id, programme_id, batch_id, semester_id, created_at, subjects(name), programmes(name), batches(name), semesters(name), sections!inner(name, campus_id)"
        : "id, subject_id, section_id, programme_id, batch_id, semester_id, created_at, subjects(name), programmes(name), batches(name), semesters(name), sections(name)",
    )
    .eq("faculty_profile_id", profile.id)
    .eq("status", "ACTIVE")
    .order("created_at", { ascending: false })
    .limit(50);
  if (campusId) {
    classesQuery = classesQuery.eq("sections.campus_id", campusId);
  }
  const todaysClassesPromise = loadOwnFacultyTodaysClassesMetric(session.user.institution_id);
  const academicOpsPromise = loadAcademicOpsSnapshot(supabase, {
    userId: session.user.id,
    campusId,
  });
  const { data: classes, error: classError } = await classesQuery;

  if (classError) {
    void todaysClassesPromise.catch(() => undefined);
    void academicOpsPromise.catch(() => undefined);
    throw new AppError("INTERNAL_ERROR");
  }

  const rows = classes ?? [];
  if (rows.length === 0) {
    void academicOpsPromise.catch(() => undefined);
    const todaysClasses = await todaysClassesPromise.catch(() => emptyTodaysClasses());
    return { ...emptyFacultyDashboard(), ...assigned, todaysClasses };
  }

  const scopeOrFilter = assignmentScopeOrFilter(rows);
  const [{ data: studentRows, error: studentError }, todaysClasses, academicOpsSnapshot] =
    await Promise.all([
      supabase
        .from("student_academic_enrolments")
        .select("student_profile_id, programme_id, batch_id, semester_id, section_id, status")
        .eq("status", "ACTIVE")
        .or(scopeOrFilter)
        .limit(1000),
      todaysClassesPromise,
      academicOpsPromise,
    ]);
  if (studentError) {
    throw new AppError("INTERNAL_ERROR");
  }

  return {
    hasAssignments: true,
    activeClassCount: rows.length,
    subjectCount: uniqueCount(rows.map((row) => row.subject_id)),
    sectionCount: uniqueCount(rows.map((row) => row.section_id)),
    mappedStudentCount: mappedStudentCountFromAssignments(
      rows.map((row) => ({
        programmeId: row.programme_id,
        batchId: row.batch_id,
        semesterId: row.semester_id,
        sectionId: row.section_id,
        status: "ACTIVE",
      })),
      (studentRows ?? []).map((row) => ({
        studentProfileId: row.student_profile_id,
        programmeId: row.programme_id,
        batchId: row.batch_id,
        semesterId: row.semester_id,
        sectionId: row.section_id,
        status: row.status,
      })),
    ),
    classes: rows.map((row) => ({
      assignmentId: row.id,
      subjectName: nameOf(row.subjects, "Subject"),
      programmeName: nameOf(row.programmes),
      batchName: nameOf(row.batches),
      semesterName: nameOf(row.semesters),
      sectionName: nameOf(row.sections),
      assignedAt: row.created_at,
    })),
    todaysClasses,
    academicOps: {
      ...academicOpsSnapshot,
      publishedResults: null,
    },
    interviews: assigned.interviews,
    institutionTimezone: assigned.institutionTimezone,
  };
}

export function emptyFacultyDashboard(): FacultyDashboardDto {
  return {
    hasAssignments: false,
    activeClassCount: 0,
    subjectCount: 0,
    sectionCount: 0,
    mappedStudentCount: 0,
    classes: [],
    todaysClasses: emptyTodaysClasses(),
    academicOps: emptyAcademicOpsSnapshot(),
    interviews: [],
    institutionTimezone: null,
  };
}

export type FacultyAssignedStudentRow = {
  id: string;
  registerNumber: string;
  fullName: string;
  groupLabel: string;
};

/**
 * Returns students actively enrolled in the logged-in Faculty member's assigned classes,
 * strictly scoped to the Faculty member's active assignments and selected campus.
 */
export async function listOwnFacultyAssignedStudents(): Promise<FacultyAssignedStudentRow[]> {
  if (!isPublicSupabaseConfigured()) {
    return [];
  }
  const session = await requireRole(["FACULTY"]);
  const supabase = await createAuthenticatedServerClient();
  let campusId: string | null = null;
  try {
    campusId = await resolveActorCampusIdForSession(session);
  } catch {
    campusId = null;
  }

  const { data: profile } = await supabase
    .from("faculty_profiles")
    .select("id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (!profile) {
    return [];
  }

  let assignmentsQuery = supabase
    .from("faculty_assignments")
    .select(
      campusId
        ? "programme_id, batch_id, semester_id, section_id, sections!inner(id, campus_id)"
        : "programme_id, batch_id, semester_id, section_id",
    )
    .eq("faculty_profile_id", profile.id)
    .eq("status", "ACTIVE")
    .limit(100);
  if (campusId) {
    assignmentsQuery = assignmentsQuery.eq("sections.campus_id", campusId);
  }
  const { data: assignments, error: assignmentError } = await assignmentsQuery;
  if (assignmentError) {
    throw new AppError("INTERNAL_ERROR");
  }
  const assignmentRows = (assignments ?? []) as unknown as Array<{
    programme_id: string;
    batch_id: string;
    semester_id: string;
    section_id: string;
  }>;
  if (assignmentRows.length === 0) {
    return [];
  }

  const scopeOrFilter = assignmentScopeOrFilter(assignmentRows);
  const { data: enrolments, error: enrolError } = await supabase
    .from("student_academic_enrolments")
    .select(
      "student_profile_id, programmes(name), batches(name), semesters(name), sections(name), student_profiles!inner(id, register_number, full_name, status)",
    )
    .eq("status", "ACTIVE")
    .or(scopeOrFilter)
    .limit(1000);
  if (enrolError) {
    throw new AppError("INTERNAL_ERROR");
  }

  const byStudentId = new Map<string, FacultyAssignedStudentRow>();
  for (const row of (enrolments ?? []) as unknown as Array<{
    student_profile_id: string;
    programmes: unknown;
    batches: unknown;
    semesters: unknown;
    sections: unknown;
    student_profiles:
      | { id: string; register_number: string; full_name: string; status: string }
      | Array<{ id: string; register_number: string; full_name: string; status: string }>;
  }>) {
    const sp = Array.isArray(row.student_profiles) ? row.student_profiles[0] : row.student_profiles;
    if (!sp || sp.status !== "ACTIVE") continue;
    const id = String(sp.id);
    if (byStudentId.has(id)) continue;
    const groupLabel = [
      nameOf(row.programmes),
      nameOf(row.batches),
      nameOf(row.semesters),
      nameOf(row.sections),
    ]
      .filter((part) => part && part !== "—")
      .join(" · ");
    byStudentId.set(id, {
      id,
      registerNumber: String(sp.register_number ?? ""),
      fullName: String(sp.full_name ?? ""),
      groupLabel: groupLabel || "—",
    });
  }

  return [...byStudentId.values()].sort(
    (a, b) => a.registerNumber.localeCompare(b.registerNumber) || a.fullName.localeCompare(b.fullName),
  );
}
