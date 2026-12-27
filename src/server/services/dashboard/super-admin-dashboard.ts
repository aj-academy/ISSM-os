import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { parseUuid } from "@/lib/ids/uuid";
import { logger } from "@/lib/logger/logger";
import { assertExpectedSoftDeskCampusScope } from "@/server/academics/assert-soft-desk-campus-scope";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  loadSuperAdminCampusView,
  resolveActorCampusIdForSession,
} from "@/server/services/campuses/access";
import { isCampusMembershipCurrentlyEffective } from "@/server/services/campuses/session-campus-prefetch";
import {
  emptyAcademicOpsSnapshot,
  loadAcademicOpsSnapshot,
} from "@/server/services/dashboard/academic-ops";
import { emptyTodaysClasses, loadTodaysClassesMetric } from "@/server/services/dashboard/todays-classes";
import { countCampusStudentsDetailedCached } from "@/server/services/people/campus-scoped-counts";
import { isGlobalSuperAdminRole } from "@/types/roles";
import type { RecentActivityDto, SuperAdminDashboardDto } from "@/types/dashboard";

type SuperAdminCounts = {
  activeStudents: number;
  /** True when exact student KPI is not available yet (RPC pending / timed out). */
  activeStudentsCountIncomplete: boolean;
  activeFaculty: number;
  activeFacultyCountIncomplete: boolean;
  activeProgrammes: number;
  activeEnrolments: number;
  activeEnrolmentsCountIncomplete: boolean;
  activeAssignments: number;
  studentsWithoutEnrolment: number;
  pendingImportMappings: number;
  batches: number;
  semesters: number;
  sections: number;
  subjects: number;
};

function isTransientDashboardDbFailure(error: { code?: string | null; message?: string | null } | null | undefined) {
  const code = String(error?.code ?? "");
  const message = String(error?.message ?? "");
  return (
    code === "57014" ||
    code === "25P02" ||
    /timeout|canceling statement|aborted|57014|25P02/i.test(`${code} ${message}`)
  );
}

async function resolveDashboardCampusId(
  session: Awaited<ReturnType<typeof requireAcademicAdmin>>,
): Promise<string | null> {
  // Prefer request-scoped session campus (0ms) — same stamp as students list.
  // True GSA may still need cookie campus view; SUPER_ADMIN with a single ACTIVE
  // campus row should not pay loadSuperAdminCampusView on every KPI request.
  if (session.activeCampusIds?.length === 1) {
    return session.activeCampusIds[0] ?? null;
  }
  if (isGlobalSuperAdminRole(session.roles)) {
    return (await loadSuperAdminCampusView())?.selected?.id ?? null;
  }
  try {
    return await resolveActorCampusIdForSession(session);
  } catch {
    return null;
  }
}

async function countTableExact(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  table: string,
  campusId: string | null,
  extra?: { campusColumn?: string },
): Promise<number> {
  let request = supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE");
  if (extra?.campusColumn && campusId) {
    request = request.eq(extra.campusColumn, campusId);
  }
  const { count, error } = await request;
  if (error) {
    logger.error("Dashboard table count failed", { table, code: error.code });
    throw new AppError("INTERNAL_ERROR", `Dashboard ${table} count failed.`);
  }
  return count ?? 0;
}

/**
 * Campus-scoped faculty user ids without loading the full faculty table.
 * Starts from user_campus_access for the campus, then intersects ACTIVE faculty profiles.
 */
async function listCampusFacultyUserIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  campusId: string,
): Promise<string[]> {
  const nowMs = Date.now();
  const { data: accessRows, error: accessError } = await supabase
    .from("user_campus_access")
    .select("user_id, effective_from, effective_to")
    .eq("institution_id", institutionId)
    .eq("campus_id", campusId)
    .eq("status", "ACTIVE")
    .limit(5000);
  if (accessError) {
    logger.error("Dashboard faculty campus access lookup failed", { code: accessError.code });
    throw new AppError("INTERNAL_ERROR", "Dashboard faculty count failed.");
  }
  const campusUserIds = [
    ...new Set(
      (accessRows ?? [])
        .filter((row) =>
          isCampusMembershipCurrentlyEffective(
            row as { effective_from?: string | null; effective_to?: string | null },
            nowMs,
          ),
        )
        .map((row) => String(row.user_id ?? ""))
        .filter(Boolean),
    ),
  ];
  if (campusUserIds.length === 0) return [];

  const matched: string[] = [];
  for (let i = 0; i < campusUserIds.length; i += 500) {
    const chunk = campusUserIds.slice(i, i + 500);
    const { data: facultyRows, error: facultyError } = await supabase
      .from("faculty_profiles")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("user_id", chunk)
      .limit(chunk.length);
    if (facultyError) {
      logger.error("Dashboard faculty lookup failed", { code: facultyError.code });
      throw new AppError("INTERNAL_ERROR", "Dashboard faculty count failed.");
    }
    for (const row of facultyRows ?? []) {
      const uid = String(row.user_id ?? "");
      if (uid) matched.push(uid);
    }
  }
  return [...new Set(matched)];
}

async function countCampusFacultyExact(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  campusId: string,
): Promise<number> {
  return (await listCampusFacultyUserIds(supabase, institutionId, campusId)).length;
}

async function countSectionScopedExact(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  table: "student_academic_enrolments" | "faculty_assignments",
  campusId: string | null,
): Promise<number> {
  let request = supabase
    .from(table)
    .select(campusId ? "id, sections!inner(campus_id)" : "id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE");
  if (campusId) {
    request = request.eq("sections.campus_id", campusId);
  }
  const { count, error } = await request;
  if (error) {
    logger.error("Dashboard section-scoped count failed", { table, code: error.code });
    throw new AppError("INTERNAL_ERROR", `Dashboard ${table} count failed.`);
  }
  return count ?? 0;
}

/** Structure + assignment counts only — used by deferred widgets (no student KPI stampede). */
async function loadStructureCounts(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  session: Awaited<ReturnType<typeof requireAcademicAdmin>>,
  campusId: string | null,
): Promise<
  Pick<
    SuperAdminCounts,
    | "activeProgrammes"
    | "activeAssignments"
    | "studentsWithoutEnrolment"
    | "batches"
    | "semesters"
    | "sections"
    | "subjects"
  > & { incomplete: boolean }
> {
  const institutionId = session.user.institution_id;
  const settled = await Promise.allSettled([
    countTableExact(supabase, institutionId, "programmes", campusId),
    countTableExact(supabase, institutionId, "batches", campusId, { campusColumn: "campus_id" }),
    countTableExact(supabase, institutionId, "semesters", campusId),
    countTableExact(supabase, institutionId, "sections", campusId, { campusColumn: "campus_id" }),
    countTableExact(supabase, institutionId, "subjects", campusId),
    countSectionScopedExact(supabase, institutionId, "faculty_assignments", campusId),
  ]);
  const valueOrNull = (index: number) =>
    settled[index]?.status === "fulfilled" ? (settled[index] as PromiseFulfilledResult<number>).value : null;
  const incomplete = settled.some((row) => row.status === "rejected");
  if (incomplete) {
    logger.warn("Dashboard structure counts partially failed; withholding unverified zeros", {
      failed: settled
        .map((row, index) => (row.status === "rejected" ? index : -1))
        .filter((index) => index >= 0),
    });
  }

  return {
    // Never paint failed exact counts as zero — callers must honour `incomplete`.
    activeProgrammes: valueOrNull(0) ?? 0,
    batches: valueOrNull(1) ?? 0,
    semesters: valueOrNull(2) ?? 0,
    sections: valueOrNull(3) ?? 0,
    subjects: valueOrNull(4) ?? 0,
    activeAssignments: valueOrNull(5) ?? 0,
    studentsWithoutEnrolment: 0,
    incomplete,
  };
}

export type SuperAdminDashboardOverview = Pick<
  SuperAdminDashboardDto,
  | "activeStudents"
  | "activeStudentsCountIncomplete"
  | "activeFaculty"
  | "activeFacultyCountIncomplete"
  | "activeEnrolments"
  | "activeEnrolmentsCountIncomplete"
  | "pendingImportMappings"
> & { campusId?: string | null };

export type SuperAdminDashboardWidgets = Pick<
  SuperAdminDashboardDto,
  | "activeProgrammes"
  | "activeAssignments"
  | "studentsWithoutEnrolment"
  | "structure"
  | "structureCountsIncomplete"
  | "recent"
  | "todaysClasses"
  | "academicOps"
> & {
  campusId?: string | null;
  timings?: {
    structureMs: number;
    recentMs: number;
    todaysMs: number;
    opsMs: number;
    totalMs: number;
  };
};

/** Top overview cards only — first usable dashboard content. */
export async function getSuperAdminDashboardOverview(
  requestedInstitutionId?: string,
  options?: { debugTiming?: boolean; expectedCampusId?: unknown },
): Promise<SuperAdminDashboardOverview & { timings?: Record<string, number> }> {
  const wall0 = Date.now();
  if (!isPublicSupabaseConfigured()) {
    const empty = emptySuperAdminDashboard();
    return {
      activeStudents: empty.activeStudents,
      activeStudentsCountIncomplete: empty.activeStudentsCountIncomplete,
      activeFaculty: empty.activeFaculty,
      activeFacultyCountIncomplete: empty.activeFacultyCountIncomplete,
      activeEnrolments: empty.activeEnrolments,
      activeEnrolmentsCountIncomplete: empty.activeEnrolmentsCountIncomplete,
      pendingImportMappings: empty.pendingImportMappings,
      campusId: null,
    };
  }
  const tAuth = Date.now();
  const session = await requireAcademicAdmin();
  const authMs = Date.now() - tAuth;
  const expectedCampus =
    typeof options?.expectedCampusId === "string" && parseUuid(options.expectedCampusId)
      ? parseUuid(options.expectedCampusId)
      : null;
  if (expectedCampus) {
    await assertExpectedSoftDeskCampusScope(session, expectedCampus);
  } else if (options?.expectedCampusId !== undefined && options?.expectedCampusId !== null) {
    await assertExpectedSoftDeskCampusScope(session, options.expectedCampusId);
  }
  resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const supabase = await createAuthenticatedServerClient();
  const tCampus = Date.now();
  // SoftDesk already stamped campus on the shell — reuse after scope assert (no second resolve).
  const campusId = expectedCampus ?? (await resolveDashboardCampusId(session));
  const campusMs = Date.now() - tCampus;

  if (!campusId && !isGlobalSuperAdminRole(session.roles)) {
    return {
      activeStudents: 0,
      activeStudentsCountIncomplete: false,
      activeFaculty: 0,
      activeFacultyCountIncomplete: false,
      activeEnrolments: 0,
      activeEnrolmentsCountIncomplete: false,
      pendingImportMappings: 0,
      campusId: null,
      ...(options?.debugTiming
        ? {
            timings: {
              authMs,
              campusMs,
              countsMs: 0,
              totalMs: Date.now() - wall0,
            },
          }
        : {}),
    };
  }

  const institutionId = session.user.institution_id;

  const tCounts = Date.now();
  if (campusId && typeof supabase.rpc === "function") {
    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        "campus_dashboard_overview_counts",
        { p_campus_id: campusId },
      );
      if (!rpcError && rpcData && typeof rpcData === "object" && !Array.isArray(rpcData)) {
        const record = rpcData as Record<string, unknown>;
        const students = Number(record.activeStudents);
        const faculty = Number(record.activeFaculty);
        const enrolments = Number(record.activeEnrolments);
        if (
          Number.isFinite(students) &&
          students >= 0 &&
          Number.isInteger(students) &&
          Number.isFinite(faculty) &&
          faculty >= 0 &&
          Number.isInteger(faculty) &&
          Number.isFinite(enrolments) &&
          enrolments >= 0 &&
          Number.isInteger(enrolments)
        ) {
          const countsMs = Date.now() - tCounts;
          return {
            activeStudents: students,
            activeStudentsCountIncomplete: false,
            activeFaculty: faculty,
            activeFacultyCountIncomplete: false,
            activeEnrolments: enrolments,
            activeEnrolmentsCountIncomplete: false,
            pendingImportMappings: 0,
            campusId,
            ...(options?.debugTiming
              ? {
                  timings: {
                    authMs,
                    campusMs,
                    countsMs,
                    overviewRpcMs: countsMs,
                    studentsMs: 0,
                    facultyMs: 0,
                    enrolmentsMs: 0,
                    totalMs: Date.now() - wall0,
                  },
                }
              : {}),
          };
        }
      }

      // Transient RPC failure: do NOT amplify pool pressure with parallel exact-count fallbacks.
      if (isTransientDashboardDbFailure(rpcError)) {
        logger.warn("Dashboard overview RPC timed out; withholding KPI totals (no fallback stampede)", {
          code: rpcError?.code ?? "57014",
        });
        const countsMs = Date.now() - tCounts;
        return {
          activeStudents: 0,
          activeStudentsCountIncomplete: true,
          activeFaculty: 0,
          activeFacultyCountIncomplete: true,
          activeEnrolments: 0,
          activeEnrolmentsCountIncomplete: true,
          pendingImportMappings: 0,
          campusId,
          ...(options?.debugTiming
            ? {
                timings: {
                  authMs,
                  campusMs,
                  countsMs,
                  overviewRpcMs: countsMs,
                  studentsMs: 0,
                  facultyMs: 0,
                  enrolmentsMs: 0,
                  totalMs: Date.now() - wall0,
                  fallbackSkipped: 1,
                },
              }
            : {}),
        };
      }

      logger.warn("Dashboard overview RPC unavailable; falling back to direct queries", {
        code: rpcError?.code ?? "INVALID_PAYLOAD",
      });
    } catch (error: unknown) {
      const code =
        error && typeof error === "object" && "code" in error
          ? String((error as { code?: unknown }).code ?? "RPC_THROW")
          : "RPC_THROW";
      if (isTransientDashboardDbFailure({ code, message: error instanceof Error ? error.message : String(error) })) {
        logger.warn("Dashboard overview RPC threw transiently; withholding KPI totals", { code });
        return {
          activeStudents: 0,
          activeStudentsCountIncomplete: true,
          activeFaculty: 0,
          activeFacultyCountIncomplete: true,
          activeEnrolments: 0,
          activeEnrolmentsCountIncomplete: true,
          pendingImportMappings: 0,
          campusId,
        };
      }
      logger.warn("Dashboard overview RPC unavailable; falling back to direct queries", { code });
    }
  }

  const countTable = async (table: string, campusColumn?: string) => {
    let request = supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE");
    if (campusColumn && campusId) {
      request = request.eq(campusColumn, campusId);
    }
    const { count, error } = await request;
    if (error) {
      // Under concurrency, exact counts may 57014/25P02 — withhold rather than 500 the desk.
      logger.error("Dashboard overview count failed", { table, code: error.code });
      if (isTransientDashboardDbFailure(error)) {
        return null;
      }
      throw new AppError("INTERNAL_ERROR", `Dashboard ${table} count failed.`);
    }
    return count ?? 0;
  };

  let studentsMs = 0;
  let facultyMs = 0;
  let enrolmentsMs = 0;
  const timedStudents = async () => {
    const t0 = Date.now();
    try {
      return await (campusId
        ? countCampusStudentsDetailedCached(supabase, {
            actorUserId: session.user.id,
            institutionId,
            campusId,
            status: "ACTIVE",
          }).then(
            async (value) => {
              if (value.complete) return { ok: true as const, value };
              // Incomplete cache must not invent zeros — surface incomplete to the desk.
              return { ok: true as const, value };
            },
            async () => ({ ok: false as const, error: new Error("student_count_failed") }),
          )
        : countTable("student_profiles").then(
            (value) =>
              value == null
                ? {
                    ok: true as const,
                    value: { total: 0, complete: false as const, source: "eq_head" as const },
                  }
                : {
                    ok: true as const,
                    value: { total: value, complete: true as const, source: "eq_head" as const },
                  },
            (error: unknown) => ({ ok: false as const, error }),
          ));
    } finally {
      studentsMs = Date.now() - t0;
    }
  };
  const timedFaculty = async (): Promise<{ ok: true; value: number } | { ok: false }> => {
    const t0 = Date.now();
    try {
      if (campusId) {
        return { ok: true, value: await countCampusFacultyExact(supabase, institutionId, campusId) };
      }
      const value = await countTable("faculty_profiles");
      if (value == null) return { ok: false };
      return { ok: true, value };
    } catch {
      return { ok: false };
    } finally {
      facultyMs = Date.now() - t0;
    }
  };
  const timedEnrolments = async (): Promise<{ ok: true; value: number } | { ok: false }> => {
    const t0 = Date.now();
    try {
      return {
        ok: true,
        value: await countSectionScopedExact(
          supabase,
          institutionId,
          "student_academic_enrolments",
          campusId,
        ),
      };
    } catch {
      return { ok: false };
    } finally {
      enrolmentsMs = Date.now() - t0;
    }
  };
  const [studentsSettled, facultySettled, enrolmentsSettled] = await Promise.all([
    timedStudents(),
    timedFaculty(),
    timedEnrolments(),
  ]);
  const countsMs = Date.now() - tCounts;

  let activeStudents = 0;
  let activeStudentsCountIncomplete = false;
  if (!studentsSettled.ok) {
    activeStudentsCountIncomplete = true;
  } else if (!studentsSettled.value.complete) {
    activeStudentsCountIncomplete = true;
  } else {
    activeStudents = studentsSettled.value.total;
  }

  const activeFacultyCountIncomplete = !facultySettled.ok;
  const activeFaculty = facultySettled.ok ? facultySettled.value : 0;
  const activeEnrolmentsCountIncomplete = !enrolmentsSettled.ok;
  const activeEnrolments = enrolmentsSettled.ok ? enrolmentsSettled.value : 0;

  return {
    activeStudents,
    activeStudentsCountIncomplete,
    activeFaculty,
    activeFacultyCountIncomplete,
    activeEnrolments,
    activeEnrolmentsCountIncomplete,
    pendingImportMappings: 0,
    campusId,
    ...(options?.debugTiming
      ? {
          timings: {
            authMs,
            campusMs,
            countsMs,
            studentsMs,
            facultyMs,
            enrolmentsMs,
            totalMs: Date.now() - wall0,
          },
        }
      : {}),
  };
}

/** Secondary structure + ops widgets — after overview paints. */
export async function getSuperAdminDashboardWidgets(
  requestedInstitutionId?: string,
  options?: { debugTiming?: boolean; expectedCampusId?: unknown },
): Promise<SuperAdminDashboardWidgets> {
  const wall0 = Date.now();
  if (!isPublicSupabaseConfigured()) {
    const empty = emptySuperAdminDashboard();
    return {
      activeProgrammes: empty.activeProgrammes,
      activeAssignments: empty.activeAssignments,
      studentsWithoutEnrolment: empty.studentsWithoutEnrolment,
      structure: empty.structure,
      structureCountsIncomplete: empty.structureCountsIncomplete,
      recent: empty.recent,
      todaysClasses: empty.todaysClasses,
      academicOps: empty.academicOps,
      campusId: null,
    };
  }
  const session = await requireAcademicAdmin();
  const expectedCampus =
    typeof options?.expectedCampusId === "string" && parseUuid(options.expectedCampusId)
      ? parseUuid(options.expectedCampusId)
      : null;
  if (expectedCampus) {
    await assertExpectedSoftDeskCampusScope(session, expectedCampus);
  } else if (options?.expectedCampusId !== undefined && options?.expectedCampusId !== null) {
    await assertExpectedSoftDeskCampusScope(session, options.expectedCampusId);
  }
  resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const supabase = await createAuthenticatedServerClient();
  const campusId = expectedCampus ?? (await resolveDashboardCampusId(session));

  if (!campusId && !isGlobalSuperAdminRole(session.roles)) {
    const empty = emptySuperAdminDashboard();
    return {
      activeProgrammes: 0,
      activeAssignments: 0,
      studentsWithoutEnrolment: 0,
      structure: empty.structure,
      structureCountsIncomplete: false,
      recent: [],
      todaysClasses: empty.todaysClasses,
      academicOps: empty.academicOps,
      campusId: null,
    };
  }

  const tStructure = Date.now();
  const structurePromise = loadStructureCounts(supabase, session, campusId);
  const recentPromise = loadRecentActivity(supabase, session.user.institution_id, campusId);
  const todaysPromise = loadTodaysClassesMetric(session.user.institution_id, campusId);
  const opsPromise = loadAcademicOpsSnapshot(supabase, {
    userId: session.user.id,
    campusId,
  });

  const [structureSettled, recentSettled, todaysSettled, opsSettled] = await Promise.allSettled([
    structurePromise,
    recentPromise,
    todaysPromise,
    opsPromise,
  ]);
  const structureMs = Date.now() - tStructure;

  if (structureSettled.status === "rejected") {
    logger.error("Dashboard structure counts failed");
  }
  if (recentSettled.status === "rejected") {
    logger.error("Dashboard recent activity failed");
  }
  if (todaysSettled.status === "rejected") {
    logger.error("Dashboard todays classes failed");
  }
  if (opsSettled.status === "rejected") {
    logger.error("Dashboard academic ops failed");
  }

  const counts =
    structureSettled.status === "fulfilled"
      ? structureSettled.value
      : {
          activeProgrammes: 0,
          batches: 0,
          semesters: 0,
          sections: 0,
          subjects: 0,
          activeAssignments: 0,
          studentsWithoutEnrolment: 0,
          incomplete: true,
        };
  const structureCountsIncomplete =
    structureSettled.status === "rejected" || Boolean(counts.incomplete);

  return {
    activeProgrammes: structureCountsIncomplete ? 0 : Number(counts.activeProgrammes ?? 0),
    activeAssignments: structureCountsIncomplete ? 0 : Number(counts.activeAssignments ?? 0),
    studentsWithoutEnrolment: Number(counts.studentsWithoutEnrolment ?? 0),
    structure: {
      programmes: structureCountsIncomplete ? 0 : Number(counts.activeProgrammes ?? 0),
      batches: structureCountsIncomplete ? 0 : Number(counts.batches ?? 0),
      semesters: structureCountsIncomplete ? 0 : Number(counts.semesters ?? 0),
      sections: structureCountsIncomplete ? 0 : Number(counts.sections ?? 0),
      subjects: structureCountsIncomplete ? 0 : Number(counts.subjects ?? 0),
    },
    structureCountsIncomplete,
    recent: recentSettled.status === "fulfilled" ? recentSettled.value : [],
    todaysClasses:
      todaysSettled.status === "fulfilled" ? todaysSettled.value : emptyTodaysClasses(),
    academicOps:
      opsSettled.status === "fulfilled"
        ? { ...opsSettled.value, publishedResults: null }
        : emptyAcademicOpsSnapshot(),
    campusId,
    ...(options?.debugTiming
      ? {
          timings: {
            structureMs,
            recentMs: 0,
            todaysMs: 0,
            opsMs: 0,
            totalMs: Date.now() - wall0,
          },
        }
      : {}),
  };
}

export async function getSuperAdminDashboard(requestedInstitutionId?: string): Promise<SuperAdminDashboardDto> {
  const [overview, widgets] = await Promise.all([
    getSuperAdminDashboardOverview(requestedInstitutionId),
    getSuperAdminDashboardWidgets(requestedInstitutionId),
  ]);
  return {
    ...overview,
    activeProgrammes: widgets.activeProgrammes,
    activeAssignments: widgets.activeAssignments,
    studentsWithoutEnrolment: widgets.studentsWithoutEnrolment,
    structure: widgets.structure,
    structureCountsIncomplete: widgets.structureCountsIncomplete,
    recent: widgets.recent,
    todaysClasses: widgets.todaysClasses,
    academicOps: widgets.academicOps,
  };
}

async function loadRecentActivity(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  campusId: string | null,
): Promise<RecentActivityDto[]> {
  const facultyUserIds = campusId
    ? await listCampusFacultyUserIds(supabase, institutionId, campusId).catch(() => [])
    : null;

  let studentReq = supabase
    .from("student_profiles")
    .select("register_number, created_at")
    .eq("institution_id", institutionId)
    .order("id", { ascending: false })
    .limit(3);
  if (campusId) studentReq = studentReq.eq("current_campus_id", campusId);

  const facultyReq =
    facultyUserIds && facultyUserIds.length === 0
      ? Promise.resolve({ data: [] as Array<{ employee_id: string; created_at: string }> })
      : (() => {
          let req = supabase
            .from("faculty_profiles")
            .select("employee_id, created_at")
            .eq("institution_id", institutionId)
            .order("id", { ascending: false })
            .limit(3);
          if (facultyUserIds) req = req.in("user_id", facultyUserIds);
          return req;
        })();

  const enrolReq = campusId
    ? supabase
        .from("student_academic_enrolments")
        .select("created_at, status, sections!inner(campus_id)")
        .eq("institution_id", institutionId)
        .eq("sections.campus_id", campusId)
        .order("id", { ascending: false })
        .limit(3)
    : supabase
        .from("student_academic_enrolments")
        .select("created_at, status")
        .eq("institution_id", institutionId)
        .order("id", { ascending: false })
        .limit(3);

  const assignReq = campusId
    ? supabase
        .from("faculty_assignments")
        .select("created_at, status, sections!inner(campus_id)")
        .eq("institution_id", institutionId)
        .eq("sections.campus_id", campusId)
        .order("id", { ascending: false })
        .limit(3)
    : supabase
        .from("faculty_assignments")
        .select("created_at, status")
        .eq("institution_id", institutionId)
        .order("id", { ascending: false })
        .limit(3);

  const [students, faculty, enrolments, assignments] = await Promise.all([
    studentReq,
    facultyReq,
    enrolReq,
    assignReq,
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
    activeStudentsCountIncomplete: false,
    activeFaculty: 0,
    activeFacultyCountIncomplete: false,
    activeProgrammes: 0,
    activeEnrolments: 0,
    activeEnrolmentsCountIncomplete: false,
    activeAssignments: 0,
    studentsWithoutEnrolment: 0,
    pendingImportMappings: 0,
    structure: { programmes: 0, batches: 0, semesters: 0, sections: 0, subjects: 0 },
    structureCountsIncomplete: false,
    recent: [],
    todaysClasses: emptyTodaysClasses(),
    academicOps: emptyAcademicOpsSnapshot(),
  };
}
