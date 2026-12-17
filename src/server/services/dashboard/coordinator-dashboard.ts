import "server-only";

import { shouldQueryCoordinatorAggregates } from "@/lib/dashboard/aggregates";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { loadCoordinatorScopes } from "@/server/authz/academic-access";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { nameOf } from "@/server/services/dashboard/counts";
import {
  emptyAcademicOpsSnapshot,
  loadAcademicOpsSnapshot,
} from "@/server/services/dashboard/academic-ops";
import { emptyTodaysClasses, loadTodaysClassesMetric } from "@/server/services/dashboard/todays-classes";
import type { CoordinatorDashboardDto, RecentActivityDto, ScopeSummaryDto } from "@/types/dashboard";

type CoordinatorCounts = {
  studentsInScope: number;
  assignmentsInScope: number;
  facultyTeachingInScope: number;
  sectionsInScope: number;
  subjectsAssignedInScope: number;
};

export async function getCoordinatorDashboard(): Promise<CoordinatorDashboardDto> {
  if (!isPublicSupabaseConfigured()) {
    return emptyCoordinatorDashboard();
  }
  const session = await requireRole(["FACULTY_COORDINATOR"]);
  let campusId: string | null = null;
  if (session.activeCampusIds?.length === 1) {
    campusId = session.activeCampusIds[0] ?? null;
  } else if ((session.activeCampusIds?.length ?? 0) > 1) {
    try {
      campusId = await resolveActorCampusIdForSession(session);
    } catch {
      return emptyCoordinatorDashboard();
    }
  }
  const scopes = await loadCoordinatorScopes(session);
  if (!shouldQueryCoordinatorAggregates(scopes)) {
    return emptyCoordinatorDashboard();
  }

  const supabase = await createAuthenticatedServerClient();
  const recentQuery = campusId
    ? supabase
        .from("faculty_assignments")
        .select("created_at, subjects(name), sections!inner(campus_id)")
        .eq("status", "ACTIVE")
        .eq("sections.campus_id", campusId)
        .order("created_at", { ascending: false })
        .limit(5)
    : supabase
        .from("faculty_assignments")
        .select("created_at, subjects(name)")
        .eq("status", "ACTIVE")
        .order("created_at", { ascending: false })
        .limit(5);
  const countsPromise: Promise<{ data: CoordinatorCounts | null; error: unknown }> = campusId
    ? loadCampusScopedCoordinatorCounts(supabase, campusId)
    : (async () => {
        const res = await supabase.rpc("coordinator_dashboard_counts");
        return {
          data: (res.data ?? null) as CoordinatorCounts | null,
          error: res.error,
        };
      })();

  const [{ data, error }, recentRows, labeledScopes, todaysClasses, academicOps] = await Promise.all([
    countsPromise,
    recentQuery,
    loadScopeSummaries(scopes),
    loadTodaysClassesMetric(session.user.institution_id, campusId),
    loadAcademicOpsSnapshot(supabase, { userId: session.user.id, campusId }),
  ]);

  if (error || recentRows.error) {
    throw new AppError("INTERNAL_ERROR");
  }

  const counts = (data ?? {}) as CoordinatorCounts;
  const recentAssignments: RecentActivityDto[] = (recentRows.data ?? []).map((row) => ({
    kind: "assignment",
    label: `Mapped ${nameOf(row.subjects, "subject")}`,
    at: row.created_at,
  }));

  return {
    hasScope: true,
    scopes: labeledScopes,
    studentsInScope: Number(counts.studentsInScope ?? 0),
    assignmentsInScope: Number(counts.assignmentsInScope ?? 0),
    facultyTeachingInScope: Number(counts.facultyTeachingInScope ?? 0),
    sectionsInScope: Number(counts.sectionsInScope ?? 0),
    subjectsAssignedInScope: Number(counts.subjectsAssignedInScope ?? 0),
    recentAssignments,
    todaysClasses,
    academicOps: { ...academicOps, publishedResults: null },
  };
}

async function loadScopeSummaries(
  scopes: Array<{
    programmeId: string | null;
    batchId: string | null;
    semesterId: string | null;
    sectionId: string | null;
  }>,
): Promise<ScopeSummaryDto[]> {
  const supabase = await createAuthenticatedServerClient();
  const programmeIds = scopes.map((scope) => scope.programmeId).filter(Boolean) as string[];
  const batchIds = scopes.map((scope) => scope.batchId).filter(Boolean) as string[];
  const semesterIds = scopes.map((scope) => scope.semesterId).filter(Boolean) as string[];
  const sectionIds = scopes.map((scope) => scope.sectionId).filter(Boolean) as string[];

  const [programmes, batches, semesters, sections] = await Promise.all([
    programmeIds.length
      ? supabase.from("programmes").select("id, name").in("id", programmeIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    batchIds.length
      ? supabase.from("batches").select("id, name").in("id", batchIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    semesterIds.length
      ? supabase.from("semesters").select("id, name").in("id", semesterIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    sectionIds.length
      ? supabase.from("sections").select("id, name").in("id", sectionIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
  ]);

  const programmeNames = new Map((programmes.data ?? []).map((row) => [row.id, row.name]));
  const batchNames = new Map((batches.data ?? []).map((row) => [row.id, row.name]));
  const semesterNames = new Map((semesters.data ?? []).map((row) => [row.id, row.name]));
  const sectionNames = new Map((sections.data ?? []).map((row) => [row.id, row.name]));

  return scopes.map((scope) => ({
    programmeName: scope.programmeId ? (programmeNames.get(scope.programmeId) ?? "Programme") : "Unscoped",
    batchName: scope.batchId ? (batchNames.get(scope.batchId) ?? null) : null,
    semesterName: scope.semesterId ? (semesterNames.get(scope.semesterId) ?? null) : null,
    sectionName: scope.sectionId ? (sectionNames.get(scope.sectionId) ?? null) : null,
  }));
}

export function emptyCoordinatorDashboard(): CoordinatorDashboardDto {
  return {
    hasScope: false,
    scopes: [],
    studentsInScope: 0,
    assignmentsInScope: 0,
    facultyTeachingInScope: 0,
    sectionsInScope: 0,
    subjectsAssignedInScope: 0,
    recentAssignments: [],
    todaysClasses: emptyTodaysClasses(),
    academicOps: emptyAcademicOpsSnapshot(),
  };
}

/**
 * Campus-scoped equivalent of `public.coordinator_dashboard_counts()` (SECURITY INVOKER).
 * Relies on the exact same RLS policies (`coordinator_has_scope`, institution, REAL/TEST)
 * while additionally filtering by the Coordinator's active selected campus (`sections.campus_id`).
 */
async function loadCampusScopedCoordinatorCounts(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  campusId: string,
): Promise<{ data: CoordinatorCounts | null; error: unknown }> {
  const [enrolRes, assignRes] = await Promise.all([
    supabase
      .from("student_academic_enrolments")
      .select("section_id, sections!inner(campus_id)")
      .eq("status", "ACTIVE")
      .eq("sections.campus_id", campusId)
      .limit(5000),
    supabase
      .from("faculty_assignments")
      .select("faculty_profile_id, section_id, subject_id, sections!inner(campus_id)")
      .eq("status", "ACTIVE")
      .eq("sections.campus_id", campusId)
      .limit(2000),
  ]);

  if (enrolRes.error || assignRes.error) {
    return { data: null, error: enrolRes.error ?? assignRes.error };
  }

  const enrolRows = enrolRes.data ?? [];
  const assignRows = assignRes.data ?? [];
  const facultyIds = new Set<string>();
  const sectionIds = new Set<string>();
  const subjectIds = new Set<string>();

  for (const row of enrolRows) {
    if (row.section_id) sectionIds.add(String(row.section_id));
  }
  for (const row of assignRows) {
    if (row.faculty_profile_id) facultyIds.add(String(row.faculty_profile_id));
    if (row.section_id) sectionIds.add(String(row.section_id));
    if (row.subject_id) subjectIds.add(String(row.subject_id));
  }

  return {
    data: {
      studentsInScope: enrolRows.length,
      assignmentsInScope: assignRows.length,
      facultyTeachingInScope: facultyIds.size,
      sectionsInScope: sectionIds.size,
      subjectsAssignedInScope: subjectIds.size,
    },
    error: null,
  };
}
