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
import { nameOf } from "@/server/services/dashboard/counts";
import {
  emptyAcademicOpsSnapshot,
  loadAcademicOpsSnapshot,
} from "@/server/services/dashboard/academic-ops";
import { emptyTodaysClasses, loadTodaysClassesMetric } from "@/server/services/dashboard/todays-classes";
import type { FacultyDashboardDto } from "@/types/dashboard";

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

export async function getFacultyDashboard(): Promise<FacultyDashboardDto> {
  if (!isPublicSupabaseConfigured()) {
    return emptyFacultyDashboard();
  }
  const session = await requireRole(["FACULTY"]);
  const supabase = await createAuthenticatedServerClient();
  const { data: profile } = await supabase
    .from("faculty_profiles")
    .select("id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (!profile) {
    return emptyFacultyDashboard();
  }

  const { data: classes, error: classError } = await supabase
    .from("faculty_assignments")
    .select(
      "id, subject_id, section_id, programme_id, batch_id, semester_id, created_at, subjects(name), programmes(name), batches(name), semesters(name), sections(name)",
    )
    .eq("faculty_profile_id", profile.id)
    .eq("status", "ACTIVE")
    .order("created_at", { ascending: false })
    .limit(50);

  if (classError) {
    throw new AppError("INTERNAL_ERROR");
  }

  const rows = classes ?? [];
  if (rows.length === 0) {
    return emptyFacultyDashboard();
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
      loadTodaysClassesMetric(session.user.institution_id),
      loadAcademicOpsSnapshot(supabase, { userId: session.user.id }),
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
  };
}
