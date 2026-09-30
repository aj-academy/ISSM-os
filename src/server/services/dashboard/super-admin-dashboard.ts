import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  emptyAcademicOpsSnapshot,
  loadAcademicOpsSnapshot,
} from "@/server/services/dashboard/academic-ops";
import { emptyTodaysClasses, loadTodaysClassesMetric } from "@/server/services/dashboard/todays-classes";
import type { RecentActivityDto, SuperAdminDashboardDto } from "@/types/dashboard";

type SuperAdminCounts = {
  activeStudents: number;
  activeFaculty: number;
  activeProgrammes: number;
  activeEnrolments: number;
  activeAssignments: number;
  studentsWithoutEnrolment: number;
  pendingImportMappings: number;
  batches: number;
  semesters: number;
  sections: number;
  subjects: number;
};

export async function getSuperAdminDashboard(requestedInstitutionId?: string): Promise<SuperAdminDashboardDto> {
  if (!isPublicSupabaseConfigured()) {
    return emptySuperAdminDashboard();
  }
  const session = await requireAcademicAdmin();
  resolveInstitutionId(session.user.institution_id, requestedInstitutionId);

  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, recent, todaysClasses, academicOps] = await Promise.all([
    supabase.rpc("super_admin_dashboard_counts"),
    loadRecentActivity(),
    loadTodaysClassesMetric(session.user.institution_id),
    loadAcademicOpsSnapshot(supabase, { userId: session.user.id }),
  ]);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }

  const counts = (data ?? {}) as SuperAdminCounts;
  return {
    activeStudents: Number(counts.activeStudents ?? 0),
    activeFaculty: Number(counts.activeFaculty ?? 0),
    activeProgrammes: Number(counts.activeProgrammes ?? 0),
    activeEnrolments: Number(counts.activeEnrolments ?? 0),
    activeAssignments: Number(counts.activeAssignments ?? 0),
    studentsWithoutEnrolment: Number(counts.studentsWithoutEnrolment ?? 0),
    pendingImportMappings: Number(counts.pendingImportMappings ?? 0),
    structure: {
      programmes: Number(counts.activeProgrammes ?? 0),
      batches: Number(counts.batches ?? 0),
      semesters: Number(counts.semesters ?? 0),
      sections: Number(counts.sections ?? 0),
      subjects: Number(counts.subjects ?? 0),
    },
    recent,
    todaysClasses,
    academicOps: { ...academicOps, publishedResults: null },
  };
}

async function loadRecentActivity(): Promise<RecentActivityDto[]> {
  const supabase = await createAuthenticatedServerClient();
  const [students, faculty, enrolments, assignments] = await Promise.all([
    supabase
      .from("student_profiles")
      .select("register_number, created_at")
      .order("created_at", { ascending: false })
      .limit(3),
    supabase
      .from("faculty_profiles")
      .select("employee_id, created_at")
      .order("created_at", { ascending: false })
      .limit(3),
    supabase
      .from("student_academic_enrolments")
      .select("created_at, status")
      .order("created_at", { ascending: false })
      .limit(3),
    supabase
      .from("faculty_assignments")
      .select("created_at, status")
      .order("created_at", { ascending: false })
      .limit(3),
  ]);

  return [
    ...(students.data ?? []).map((row) => ({
      kind: "student" as const,
      label: `Student ${row.register_number} added`,
      at: row.created_at,
    })),
    ...(faculty.data ?? []).map((row) => ({
      kind: "faculty" as const,
      label: `Faculty ${row.employee_id} added`,
      at: row.created_at,
    })),
    ...(enrolments.data ?? []).map((row) => ({
      kind: "enrolment" as const,
      label: `Enrolment ${String(row.status).toLowerCase()}`,
      at: row.created_at,
    })),
    ...(assignments.data ?? []).map((row) => ({
      kind: "assignment" as const,
      label: `Faculty assignment ${String(row.status).toLowerCase()}`,
      at: row.created_at,
    })),
  ]
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 8);
}

export function emptySuperAdminDashboard(): SuperAdminDashboardDto {
  return {
    activeStudents: 0,
    activeFaculty: 0,
    activeProgrammes: 0,
    activeEnrolments: 0,
    activeAssignments: 0,
    studentsWithoutEnrolment: 0,
    pendingImportMappings: 0,
    structure: { programmes: 0, batches: 0, semesters: 0, sections: 0, subjects: 0 },
    recent: [],
    todaysClasses: emptyTodaysClasses(),
    academicOps: emptyAcademicOpsSnapshot(),
  };
}
