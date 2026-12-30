import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { listOffset, type ListQuery } from "@/lib/pagination";
import { escapeLikePattern, sanitizeSearchTerm } from "@/lib/search";
import { validateProfilePhoneInput } from "@/lib/academic/profile-phone";
import { studentInputSchema, studentStatusSchema, zodFieldErrors } from "@/lib/validation/people";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePeople, assertOwnsStudent } from "@/server/authz/people";
import { assertExpectedSoftDeskCampusScope } from "@/server/academics/assert-soft-desk-campus-scope";
import { requireActiveUser, requireAcademicAdmin, type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  isUserDataClassVisibleToActor,
  loadActorScopeContext,
  type ActorScopeContext,
} from "@/server/identity/service-scope";
import {
  loadSuperAdminCampusView,
  resolveActorCampusId,
  resolveActorCampusIdForSession,
} from "@/server/services/campuses/access";
import { isGlobalSuperAdminRole, type RoleCode } from "@/types/roles";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  loadStudentInvitationStatuses,
  provisionAuthUser,
  syncAppUserStatus,
  userStatusForStudent,
} from "@/server/services/user-provisioning/provision";
import {
  createUninvitedStudentAuthUser,
  isUnfinishedStudentImportIdentity,
} from "@/server/services/imports/uninvited-student-auth";
import { loadStudentPlacementsActivationSet } from "@/server/services/student-management/placements-access";
import type { StudentProfile } from "@/types/people";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

const PAGE_BOUNDARY_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sanitizePageBoundaryId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return PAGE_BOUNDARY_ID_RE.test(trimmed) ? trimmed : null;
}

export type ListStudentsOptions = {
  /**
   * When false, return page rows without waiting on exact count.
   * Prefer for Next/Previous when the client already holds an exact total for the same filters.
   */
  includeCount?: boolean;
  /** Client-held exact total for unchanged search/status (never cross-user). */
  knownTotal?: number;
  knownTotalExact?: boolean;
  /**
   * Authorized page-boundary cursor: last student id of the previous page.
   * Used only when pageBoundaryPage === query.page and id is a UUID.
   * Never trusted for authorization or campus — only for keyset positioning.
   */
  pageBoundaryAfterId?: string | null;
  /** Expected 1-based page when applying pageBoundaryAfterId. */
  pageBoundaryPage?: number;
  /** Nearest earlier cached boundary id for jumping across unvisited pages. */
  nearestBoundaryAfterId?: string | null;
  /** Row offset already covered by nearestBoundaryAfterId (must be < from). */
  nearestBoundarySkipped?: number;
  /** QA/local only: attach phase timings (ms) to the result. */
  debugTiming?: boolean;
  /** Optional SoftDesk active campus expectation to detect cross-session revocation. */
  expectedCampusId?: unknown;
};

export type ListStudentsTimings = {
  authMs: number;
  supabaseClientMs: number;
  campusResolveMs: number;
  campusSource: "session" | "resolver" | "gsa" | "none";
  keysetSkipMs: number;
  keysetSkipBatches: number;
  listFetchMs: number;
  countMs: number;
  countSource: string | null;
  transformMs: number;
  totalMs: number;
};

export async function listStudents(query: ListQuery, options: ListStudentsOptions = {}) {
  requireConfigured();
  const wall0 = Date.now();
  const debugTiming = options.debugTiming === true;
  const timings: ListStudentsTimings = {
    authMs: 0,
    supabaseClientMs: 0,
    campusResolveMs: 0,
    campusSource: "none",
    keysetSkipMs: 0,
    keysetSkipBatches: 0,
    listFetchMs: 0,
    countMs: 0,
    countSource: null,
    transformMs: 0,
    totalMs: 0,
  };

  let t0 = Date.now();
  const session = await requireAcademicAdmin();
  if (options.expectedCampusId !== undefined && options.expectedCampusId !== null) {
    await assertExpectedSoftDeskCampusScope(session, options.expectedCampusId);
  }
  timings.authMs = Date.now() - t0;

  t0 = Date.now();
  const supabase = await createAuthenticatedServerClient();
  timings.supabaseClientMs = Date.now() - t0;

  t0 = Date.now();
  let campusId: string | null = null;
  if (isGlobalSuperAdminRole(session.roles)) {
    campusId = (await loadSuperAdminCampusView())?.selected?.id ?? null;
    timings.campusSource = "gsa";
  } else if (session.activeCampusIds?.length === 1) {
    campusId = session.activeCampusIds[0] ?? null;
    timings.campusSource = "session";
  } else {
    campusId = await resolveActorCampusId();
    timings.campusSource = "resolver";
  }
  timings.campusResolveMs = Date.now() - t0;
  if (!campusId) {
    timings.totalMs = Date.now() - wall0;
    return debugTiming
      ? { items: [], total: 0, timings }
      : { items: [], total: 0 };
  }

  const includeCount = options.includeCount !== false;
  const knownExact =
    options.knownTotalExact === true &&
    typeof options.knownTotal === "number" &&
    Number.isFinite(options.knownTotal) &&
    options.knownTotal >= 0
      ? Math.trunc(options.knownTotal)
      : null;

  const {
    countCampusStudentsDetailedCached,
    isPostgrestTimeout,
  } = await import("@/server/services/people/campus-scoped-counts");

  const from = listOffset(query);
  // Order by id + keyset (not updated_at / high offsets): MODULE_ADMIN RLS 57014
  // on order(updated_at) and on range offsets ≥ ~200.
  let searchEq: { column: "register_number" | "official_email"; value: string } | null = null;
  /**
   * Contains name search (`ILIKE %term%`) — requires authorized pg_trgm GIN index on QA.
   * Without that index, MODULE_ADMIN RLS still times out at ~1.8k+ students.
   */
  let searchNameContains: string | null = null;
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    // Prefer equality for register/email; name uses contains (not prefix-only).
    if (term.includes("@")) {
      searchEq = { column: "official_email", value: term.toLowerCase() };
    } else if (/^[A-Za-z0-9][A-Za-z0-9._-]*\d[A-Za-z0-9._-]*$/.test(term) || /^PERF3K-/i.test(term)) {
      // Register-like tokens (contain a digit or PERF3K- prefix), not plain name words.
      searchEq = { column: "register_number", value: term.toUpperCase() };
    } else if (/^[A-Za-z][A-Za-z .'-]{0,80}$/.test(term)) {
      searchNameContains = term;
    } else {
      throw new AppError(
        "VALIDATION_ERROR",
        "Search by register number, official email, or student name.",
      );
    }
  }

  const buildStudentQuery = (columns: string) => {
    let request = supabase
      .from("student_profiles")
      .select(columns)
      .eq("institution_id", session.user.institution_id)
      .eq("current_campus_id", campusId);
    if (query.status !== "ALL") {
      request = request.eq("status", query.status);
    }
    if (searchEq) {
      request = request.eq(searchEq.column, searchEq.value);
    }
    if (searchNameContains) {
      request = request.ilike("full_name", `%${searchNameContains}%`);
    }
    return request;
  };

  // Position via: (1) exact prior page cursor, (2) direct .range() for shallow jumps (<=500 rows),
  // or (3) keyset walk (250/batch, resuming from nearest client boundary if available).
  let lastId: string | null = null;
  let skipped = 0;
  const skipBatch = 250;
  const skipStarted = Date.now();
  let skipBatches = 0;
  const boundaryAfterId = sanitizePageBoundaryId(options.pageBoundaryAfterId);
  const boundaryPage =
    typeof options.pageBoundaryPage === "number" && Number.isFinite(options.pageBoundaryPage)
      ? Math.trunc(options.pageBoundaryPage)
      : null;
  const canUseBoundary =
    from > 0 &&
    boundaryAfterId != null &&
    boundaryPage != null &&
    boundaryPage === query.page;

  const nearestBoundaryId = sanitizePageBoundaryId(options.nearestBoundaryAfterId);
  const nearestSkippedRaw =
    typeof options.nearestBoundarySkipped === "number" &&
    Number.isFinite(options.nearestBoundarySkipped)
      ? Math.trunc(options.nearestBoundarySkipped)
      : 0;

  let data: unknown[] | null = null;
  let error: { code?: string; message?: string } | null = null;

  const fetchKeysetSkippedPage = async () => {
    lastId = null;
    skipped = 0;
    if (nearestBoundaryId && nearestSkippedRaw > 0 && nearestSkippedRaw < from) {
      lastId = nearestBoundaryId;
      skipped = nearestSkippedRaw;
    }
    while (skipped < from) {
      skipBatches += 1;
      const take = Math.min(skipBatch, from - skipped);
      let skipRequest = buildStudentQuery("id").order("id", { ascending: true }).limit(take);
      if (lastId) skipRequest = skipRequest.gt("id", lastId);
      const { data: skippedRows, error: skipError } = await skipRequest;
      if (skipError) {
        logger.error("Student list keyset skip failed", { code: skipError.code });
        if (isPostgrestTimeout(skipError)) {
          throw new AppError(
            "INTERNAL_ERROR",
            "Student list timed out while paging. Try page 1 or an exact register search.",
          );
        }
        throw new AppError("INTERNAL_ERROR");
      }
      const rows = (skippedRows ?? []) as unknown as Array<{ id: string }>;
      if (rows.length === 0) {
        timings.keysetSkipMs = Date.now() - skipStarted;
        timings.keysetSkipBatches = skipBatches;
        timings.totalMs = Date.now() - wall0;
        const empty = {
          items: [] as StudentProfile[],
          total: skipped,
          countIncomplete: false as const,
          pageBoundaryId: null as string | null,
        };
        return { earlyEmpty: debugTiming ? { ...empty, timings } : empty };
      }
      skipped += rows.length;
      lastId = String(rows[rows.length - 1]?.id ?? "");
      if (!lastId || rows.length < take) break;
    }
    timings.keysetSkipMs = Date.now() - skipStarted;
    timings.keysetSkipBatches = skipBatches;

    let pageRequest = buildStudentQuery(
      "id, institution_id, user_id, register_number, full_name, official_email, mobile, status, created_at, updated_at",
    )
      .order("id", { ascending: true })
      .limit(query.pageSize);
    if (lastId) pageRequest = pageRequest.gt("id", lastId);

    const listStarted = Date.now();
    const res = await pageRequest;
    timings.listFetchMs = Date.now() - listStarted;
    return { res };
  };

  if (canUseBoundary && boundaryAfterId) {
    lastId = boundaryAfterId;
    timings.keysetSkipMs = Date.now() - skipStarted;
    timings.keysetSkipBatches = 0;
    const listStarted = Date.now();
    const res = await buildStudentQuery(
      "id, institution_id, user_id, register_number, full_name, official_email, mobile, status, created_at, updated_at",
    )
      .order("id", { ascending: true })
      .gt("id", lastId)
      .limit(query.pageSize);
    timings.listFetchMs = Date.now() - listStarted;
    data = res.data as unknown[] | null;
    error = res.error;
  } else if (from > 0 && from <= 500 && !(nearestBoundaryId && nearestSkippedRaw >= from - skipBatch)) {
    // Shallow jump (Pages 2–21 at 25/page): single deterministic range query avoids N sequential keyset RTTs.
    timings.keysetSkipMs = 0;
    timings.keysetSkipBatches = 0;
    const listStarted = Date.now();
    const rangeRes = await buildStudentQuery(
      "id, institution_id, user_id, register_number, full_name, official_email, mobile, status, created_at, updated_at",
    )
      .order("id", { ascending: true })
      .range(from, from + query.pageSize - 1);
    timings.listFetchMs = Date.now() - listStarted;
    if (rangeRes.error && isPostgrestTimeout(rangeRes.error)) {
      const fallback = await fetchKeysetSkippedPage();
      if ("earlyEmpty" in fallback && fallback.earlyEmpty) return fallback.earlyEmpty;
      data = (fallback.res?.data as unknown[] | null) ?? null;
      error = fallback.res?.error ?? null;
    } else {
      data = (rangeRes.data as unknown[] | null) ?? null;
      error = rangeRes.error;
    }
  } else if (from === 0) {
    timings.keysetSkipMs = 0;
    timings.keysetSkipBatches = 0;
    const listStarted = Date.now();
    const res = await buildStudentQuery(
      "id, institution_id, user_id, register_number, full_name, official_email, mobile, status, created_at, updated_at",
    )
      .order("id", { ascending: true })
      .limit(query.pageSize);
    timings.listFetchMs = Date.now() - listStarted;
    data = (res.data as unknown[] | null) ?? null;
    error = res.error;
  } else {
    const walked = await fetchKeysetSkippedPage();
    if ("earlyEmpty" in walked && walked.earlyEmpty) return walked.earlyEmpty;
    data = (walked.res?.data as unknown[] | null) ?? null;
    error = walked.res?.error ?? null;
  }
  if (error) {
    logger.error("Student list failed", { code: error.code });
    if (isPostgrestTimeout(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        searchNameContains
          ? "Name search timed out. Authorize QA pg_trgm name index, or search by exact register/email."
          : "Student list timed out. Try a more specific register number or email search.",
      );
    }
    throw new AppError("INTERNAL_ERROR");
  }

  const transformStarted = Date.now();
  const rawItems = (data ?? []) as unknown as StudentProfile[];
  const [inviteStatusMap, placementsActiveSet] = await Promise.all([
    loadStudentInvitationStatuses(
      session.user.institution_id,
      rawItems.map((s) => ({ userId: String(s.user_id), officialEmail: String(s.official_email) })),
    ),
    loadStudentPlacementsActivationSet(
      session.user.institution_id,
      rawItems.map((s) => String(s.user_id)),
    ),
  ]);
  const items = rawItems.map((s) => ({
    ...s,
    invitation_status: inviteStatusMap.get(String(s.user_id)) ?? "NOT_INVITED",
    placements_activated: placementsActiveSet.has(String(s.user_id)),
  }));
  const pageBoundaryId =
    items.length > 0 ? sanitizePageBoundaryId(String(items[items.length - 1]?.id ?? "")) : null;
  const provisionalTotal =
    from + items.length + (items.length >= query.pageSize ? query.pageSize : 0);
  timings.transformMs = Date.now() - transformStarted;

  /** Campus totals for the directory chips; they do not depend on the status filter or search. */
  let summary: { total: number | null; active: number | null } | null = null;

  const finish = <T extends Record<string, unknown>>(result: T) => {
    timings.totalMs = Date.now() - wall0;
    const withBoundary = { ...result, pageBoundaryId, summary };
    return debugTiming ? { ...withBoundary, timings } : withBoundary;
  };

  // Pagination with an unchanged filter set: reuse client exact total; do not re-RPC.
  if (!includeCount) {
    if (knownExact != null) {
      timings.countSource = "client_known_exact";
      return finish({ items, total: knownExact, countIncomplete: false as const });
    }
    timings.countSource = "provisional";
    return finish({
      items,
      total: provisionalTotal,
      countIncomplete: true as const,
      countErrorMessage: "Exact total pending; page rows are authoritative.",
    });
  }

  try {
    const countStarted = Date.now();
    const countAll = () =>
      Promise.all(
        ["ALL", "ACTIVE"].map((status) =>
          countCampusStudentsDetailedCached(supabase, {
            actorUserId: session.user.id,
            institutionId: session.user.institution_id,
            campusId,
            status,
          }),
        ),
      );
    let [all, active] = await countAll();
    const loaded = from + items.length;
    if (all!.total < loaded || (query.status === "ACTIVE" && active!.total < loaded)) {
      // Another server instance added students after these totals were cached.
      const { invalidateCampusStudentCountCache } = await import(
        "@/server/services/people/campus-scoped-counts"
      );
      invalidateCampusStudentCountCache({ actorUserId: session.user.id, campusId });
      [all, active] = await countAll();
    }
    summary = {
      total: all!.complete ? all!.total : null,
      active: active!.complete ? active!.total : null,
    };
    // Name contains: single head count under RLS (post-InitPlan). Avoid multi-page keyset walks.
    const counted = searchNameContains
      ? await (async () => {
          let request = supabase
            .from("student_profiles")
            .select("id", { count: "exact", head: true })
            .eq("institution_id", session.user.institution_id)
            .eq("current_campus_id", campusId)
            .ilike("full_name", `%${searchNameContains}%`);
          if (query.status !== "ALL") {
            request = request.eq("status", query.status);
          }
          const { count: headCount, error: headError } = await request;
          if (headError) {
            if (isPostgrestTimeout(headError)) {
              throw new AppError(
                "INTERNAL_ERROR",
                "Name search total timed out. Try a more specific name, register number, or email.",
              );
            }
            throw new AppError("INTERNAL_ERROR", "Student total could not be loaded.");
          }
          return {
            total: headCount ?? 0,
            complete: true as const,
            source: "eq_head" as const,
          };
        })()
      : await countCampusStudentsDetailedCached(supabase, {
          actorUserId: session.user.id,
          institutionId: session.user.institution_id,
          campusId,
          status: query.status,
          searchEq,
        });
    timings.countMs = Date.now() - countStarted;
    timings.countSource = counted.source;
    if (counted.source === "cache" && counted.total < from + items.length) {
      // Another server instance added students (for example a bulk import). The rows are newer.
      const { countCampusStudentsDetailed, invalidateCampusStudentCountCache } = await import(
        "@/server/services/people/campus-scoped-counts"
      );
      const countInput = {
        actorUserId: session.user.id,
        institutionId: session.user.institution_id,
        campusId,
        status: query.status,
        searchEq,
      };
      invalidateCampusStudentCountCache(countInput);
      const fresh = await countCampusStudentsDetailed(supabase, countInput);
      if (fresh.complete) {
        return finish({ items, total: fresh.total, countIncomplete: false as const });
      }
    }
    if (!counted.complete) {
      return finish({
        items,
        total: Math.max(provisionalTotal, counted.total),
        countIncomplete: true as const,
        countErrorMessage:
          counted.source === "unavailable"
            ? "Exact student total is unavailable; page rows are still authoritative."
            : "Exact student total did not finish; pagination total is provisional, not final.",
      });
    }
    return finish({ items, total: counted.total, countIncomplete: false as const });
  } catch (countError) {
    // Page rows succeeded — never report a successful empty total of 0.
    logger.error("Student list count failed", {
      code: countError instanceof AppError ? countError.code : "UNKNOWN",
    });
    if (items.length === 0) {
      throw countError instanceof AppError
        ? countError
        : new AppError("INTERNAL_ERROR", "Student total could not be loaded.");
    }
    timings.countSource = "error_provisional";
    return finish({
      items,
      total: provisionalTotal,
      countIncomplete: true as const,
      countErrorMessage:
        countError instanceof AppError
          ? countError.safeMessage
          : "Student records loaded but the exact total timed out.",
    });
  }
}

export { getOwnStudentProfile } from "@/server/services/student-management/own-student-profile";

export async function getManagedStudentProfile(id: string) {
  requireConfigured();
  const { requireMappingManager } = await import("@/server/authz/academic-access");
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_profiles")
    .select("*")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Student profile was not found.");
  return data as StudentProfile;
}

export async function getStudentById(id: string) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_profiles")
    .select("*")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Student get failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Student profile was not found.");
  }
  return data as StudentProfile;
}

type ServiceClient = ReturnType<typeof createServiceRoleClient>;
type EmbeddedRole = { code?: string | null } | Array<{ code?: string | null }> | null;

function normalizedRoleCodes(rows: Array<{ roles?: EmbeddedRole }> | null | undefined): string[] {
  const codes: string[] = [];
  for (const row of rows ?? []) {
    const raw = row.roles;
    if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (entry?.code) codes.push(String(entry.code).trim().toUpperCase());
      }
    } else if (raw?.code) {
      codes.push(String(raw.code).trim().toUpperCase());
    }
  }
  return codes;
}

function rejectForeignClientCampus(actorCampusId: string, input: unknown) {
  if (!input || typeof input !== "object") return;
  const record = input as Record<string, unknown>;
  const raw = record.campusId ?? record.campus_id ?? record.campus;
  if (typeof raw !== "string") return;
  const clientCampusId = raw.trim();
  if (clientCampusId && clientCampusId !== actorCampusId) {
    throw new AppError(
      "FORBIDDEN",
      "You cannot create a student in a campus that differs from your active campus.",
    );
  }
}

async function assertActiveCampusInInstitution(
  service: ServiceClient,
  institutionId: string,
  campusId: string,
) {
  const { data, error } = await service
    .from("campuses")
    .select("id, status")
    .eq("id", campusId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) {
    logger.error("Student campus verification failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data || String(data.status ?? "").toUpperCase() !== "ACTIVE") {
    throw new AppError(
      "FORBIDDEN",
      "Your campus assignment is inactive or not available in this institution.",
    );
  }
}

async function resolveExistingEmailIdentityForStudent(
  service: ServiceClient,
  input: {
    institutionId: string;
    actorCampusId: string;
    actorUserId: string;
    scopeCtx: ActorScopeContext;
    officialEmail: string;
    /** Auth user created moments ago by this same call. It has no STUDENT role yet by design. */
    justCreatedUserId?: string | null;
  },
): Promise<{ recoverableUserId: string | null }> {
  const { data: userRows, error: userError } = await service
    .from("users")
    .select("id, email, institution_id, status")
    .ilike("email", escapeLikePattern(input.officialEmail));
  if (userError) {
    logger.error("Existing user lookup during student create failed", { code: userError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const exactUsers = (userRows ?? []).filter(
    (row) => String(row.email ?? "").trim().toLowerCase() === input.officialEmail,
  );
  if (exactUsers.length === 0) {
    return { recoverableUserId: null };
  }
  if (
    exactUsers.length > 1 ||
    exactUsers.some((row) => String(row.institution_id ?? "") !== input.institutionId)
  ) {
    throw new AppError(
      "CONFLICT",
      "This email is already associated with an account in another institution.",
      { fieldErrors: { officialEmail: "This official email cannot be used here." } },
    );
  }

  const existing = exactUsers[0]!;
  const existingUserId = String(existing.id);
  if (String(existing.status).toUpperCase() === "SUSPENDED") {
    throw new AppError("FORBIDDEN", "A suspended account cannot be recovered through student creation.");
  }

  // An account created moments ago by this call is not classified yet; createStudent verifies
  // its data scope right after provisioning, before any profile is written.
  if (
    input.justCreatedUserId !== existingUserId &&
    !(await isUserDataClassVisibleToActor(
      input.scopeCtx,
      existingUserId,
      service,
      input.actorUserId,
    ))
  ) {
    throw new AppError(
      "FORBIDDEN",
      "This email belongs to a protected account outside your data scope and cannot be used here.",
      {
        fieldErrors: {
          officialEmail: "This email belongs to a protected account outside your data scope.",
        },
      },
    );
  }

  const [studentRes, facultyRes, rolesRes, modulesRes, campusRes, admissionsRes, moduleRolesRes] =
    await Promise.all([
      service.from("student_profiles").select("id").eq("user_id", existingUserId).maybeSingle(),
      service.from("faculty_profiles").select("id").eq("user_id", existingUserId).maybeSingle(),
      service.from("user_roles").select("status, roles(code)").eq("user_id", existingUserId),
      service
        .from("user_module_access")
        .select("module, status")
        .eq("user_id", existingUserId),
      service
        .from("user_campus_access")
        .select("campus_id")
        .eq("user_id", existingUserId)
        .eq("status", "ACTIVE"),
      service
        .from("admissions_memberships")
        .select("id")
        .eq("user_id", existingUserId)
        .maybeSingle(),
      service.from("user_module_roles").select("status, roles(code)").eq("user_id", existingUserId),
    ]);

  const admissionsMissing =
    admissionsRes.error &&
    (admissionsRes.error.code === "42P01" || admissionsRes.error.code === "PGRST205");
  if (
    studentRes.error ||
    facultyRes.error ||
    rolesRes.error ||
    moduleRolesRes.error ||
    modulesRes.error ||
    campusRes.error ||
    (admissionsRes.error && !admissionsMissing)
  ) {
    logger.error("Existing identity link verification failed during student create", {
      code:
        studentRes.error?.code ??
        facultyRes.error?.code ??
        rolesRes.error?.code ??
        moduleRolesRes.error?.code ??
        modulesRes.error?.code ??
        campusRes.error?.code ??
        admissionsRes.error?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  if (studentRes.data?.id) {
    throw new AppError("CONFLICT", "A student profile already exists for this email.", {
      fieldErrors: { officialEmail: "This official email is already linked to a student profile." },
    });
  }
  if (facultyRes.data?.id || admissionsRes.data?.id) {
    throw new AppError(
      "CONFLICT",
      "This email belongs to an existing staff account and cannot be registered as a student.",
      { fieldErrors: { officialEmail: "This email belongs to an existing staff account." } },
    );
  }

  const roleCodes = normalizedRoleCodes(
    [...(rolesRes.data ?? []), ...(moduleRolesRes.data ?? [])] as Array<{ roles?: EmbeddedRole }>,
  );
  if (roleCodes.some((code) => code !== "STUDENT")) {
    throw new AppError(
      "CONFLICT",
      "This email belongs to an existing staff or administrative account and cannot be registered as a student.",
      { fieldErrors: { officialEmail: "This email belongs to an existing non-student account." } },
    );
  }

  const modules = (modulesRes.data ?? []).map((row) =>
    String(row.module ?? "").trim().toUpperCase(),
  );
  if (modules.some((mod) => mod && mod !== "ACADEMICS")) {
    throw new AppError(
      "CONFLICT",
      "This email belongs to an existing institutional account outside student onboarding.",
      { fieldErrors: { officialEmail: "This email belongs to an existing institutional account." } },
    );
  }

  const campusRows = campusRes.data ?? [];
  if (
    campusRows.length > 1 ||
    campusRows.some((row) => String(row.campus_id ?? "") !== input.actorCampusId)
  ) {
    throw new AppError(
      "FORBIDDEN",
      "This account is already assigned to another campus and cannot be registered here.",
      { fieldErrors: { officialEmail: "This account belongs to another campus." } },
    );
  }

  // Only recover an identity that already entered student provisioning; never auto-attach
  // STUDENT to an unrelated existing account. Provisioning is proven by a STUDENT role row,
  // by this call having just created the account, or by an unused Student Import account
  // that was left behind before its role was assigned.
  if (!roleCodes.includes("STUDENT")) {
    const ownedByThisWorkflow =
      input.justCreatedUserId === existingUserId ||
      (roleCodes.length === 0 &&
        modules.length === 0 &&
        campusRows.length === 0 &&
        (await isUnfinishedStudentImportIdentity(service, {
          userId: existingUserId,
          email: input.officialEmail,
          institutionId: input.institutionId,
        })));
    if (!ownedByThisWorkflow) {
      throw new AppError(
        "CONFLICT",
        "An existing account already uses this email and was not created by a student import. An administrator must confirm who owns the account, or use a different email.",
        { fieldErrors: { officialEmail: "An account already exists for this email." } },
      );
    }
  }

  return { recoverableUserId: existingUserId };
}

async function compensateFailedStudentProvisioning(
  service: ServiceClient,
  input: { userId: string; institutionId: string },
) {
  try {
    const { data: profileRow, error: profileError } = await service
      .from("student_profiles")
      .select("id")
      .eq("user_id", input.userId)
      .maybeSingle();
    if (profileError) throw profileError;
    if (profileRow?.id) return false;

    const { error: userError } = await service
      .from("users")
      .update({ status: "INACTIVE", disabled_at: new Date().toISOString() })
      .eq("id", input.userId)
      .eq("institution_id", input.institutionId);

    if (userError) throw userError;

    const { data: roleRow, error: roleError } = await service
      .from("roles")
      .select("id")
      .eq("code", "STUDENT")
      .maybeSingle();
    if (roleError) throw roleError;
    if (roleRow?.id) {
      const { error: assignmentError } = await service
        .from("user_roles")
        .update({ status: "INACTIVE" })
        .eq("user_id", input.userId)
        .eq("role_id", roleRow.id);
      if (assignmentError) throw assignmentError;
    }

    const { error: moduleError } = await service
      .from("user_module_access")
      .update({ status: "INACTIVE" })
      .eq("user_id", input.userId)
      .eq("institution_id", input.institutionId)
      .eq("module", "ACADEMICS");
    if (moduleError) throw moduleError;
    return true;
  } catch (compError) {
    logger.error("Student provisioning compensation failed", {
      code: compError instanceof Error ? compError.name : "COMPENSATION_ERROR",
    });
    return false;
  }
}

export type StudentCreationContext = {
  session: SessionUser;
  institutionId: string;
  actorCampusId: string;
  scopeCtx: ActorScopeContext;
};

/**
 * Authorizes the actor and resolves campus and data scope once.
 * Bulk import reuses the result for one short batch instead of repeating these
 * queries for every row. Never keep it beyond the current request.
 */
export async function loadStudentCreationContext(
  requestedInstitutionId?: string,
  /** Academics Admin session already authorized in this request. */
  authorizedSession?: SessionUser,
): Promise<StudentCreationContext> {
  const session = authorizedSession ?? (await requireAcademicAdmin());
  assertCanManagePeople(session.roles);
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const actorCampusId = authorizedSession
    ? await resolveActorCampusIdForSession(authorizedSession)
    : await resolveActorCampusId();
  const service = createServiceRoleClient({ requestTimeoutMs: 10_000 });
  await assertActiveCampusInInstitution(service, institutionId, actorCampusId);
  const scopeCtx = await loadActorScopeContext(session.user.id, service);
  return { session, institutionId, actorCampusId, scopeCtx };
}

export async function createStudent(
  input: unknown,
  requestedInstitutionId?: string,
  options?: { skipInviteEmail?: boolean; context?: StudentCreationContext },
) {
  requireConfigured();
  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Student provisioning requires a configured Supabase service role.",
    );
  }
  const { session, institutionId, actorCampusId, scopeCtx } =
    options?.context ?? (await loadStudentCreationContext(requestedInstitutionId));
  rejectForeignClientCampus(actorCampusId, input);

  const parsed = studentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const service = createServiceRoleClient({ requestTimeoutMs: 10_000 });

  // Separate namespace from actual invitation emails: serialize the entire create/recover
  // workflow, including compensation, across server instances. No new table privileges.
  const creationLeaseKey = `student-profile:${parsed.data.officialEmail}`;
  const leaseStartedAt = Date.now();
  const { data: claimData, error: claimError } = await service.rpc("claim_student_auth_invite_lease", {
    p_institution_id: institutionId,
    p_normalized_email: creationLeaseKey,
    p_lease_ttl_seconds: 300,
  });
  if (claimError) throw new AppError("INTERNAL_ERROR", "Student creation is temporarily unavailable. No invitation was sent.");
  const claim = Array.isArray(claimData) ? claimData[0] : claimData;
  if (claim?.outcome !== "CLAIMED" || !claim.lease_token) {
    throw new AppError("CONFLICT", "Student creation is already in progress for this email. Wait before retrying.", {
      fieldErrors: { failureCode: "CREATION_IN_PROGRESS" },
    });
  }
  const assertCreationLeaseFresh = () => {
    // Stop well before expiry; reserve a minute for bounded profile/compensation writes.
    if (Date.now() - leaseStartedAt >= 240_000) {
      throw new AppError("CONFLICT", "Student creation timed out. Contact an administrator to verify the account before retrying.");
    }
  };
  try {
    await assertUniqueStudent(service, institutionId, parsed.data.registerNumber, parsed.data.officialEmail);
    const { recoverableUserId } = await resolveExistingEmailIdentityForStudent(service, {
      institutionId,
      actorCampusId,
      actorUserId: session.user.id,
      scopeCtx,
      officialEmail: parsed.data.officialEmail,
    });

    assertCreationLeaseFresh();
    let precreatedUserId = recoverableUserId;
    let justCreatedUserId: string | null = null;
    if (options?.skipInviteEmail && !precreatedUserId) {
      const created = await createUninvitedStudentAuthUser({
        email: parsed.data.officialEmail,
        fullName: parsed.data.fullName,
        institutionId,
      });
      precreatedUserId = created.id;
      justCreatedUserId = created.created ? created.id : null;
    }

    const authUser = await provisionAuthUser({
      email: parsed.data.officialEmail,
      fullName: parsed.data.fullName,
      institutionId,
      role: "STUDENT",
      actorUserId: session.user.id,
      existingUserId: precreatedUserId,
      // Partial student recovery or bulk import reuses the existing Auth/student identity without sending another email.
      reuseInvitedWithoutResend: Boolean(precreatedUserId) || Boolean(options?.skipInviteEmail),
      validateExistingIdentity: async (userId) => {
        assertCreationLeaseFresh();
        const checked = await resolveExistingEmailIdentityForStudent(service, {
          institutionId,
          actorCampusId,
          actorUserId: session.user.id,
          scopeCtx,
          officialEmail: parsed.data.officialEmail,
          justCreatedUserId,
        });
        if (checked.recoverableUserId !== userId) {
          throw new AppError("CONFLICT", "This existing identity requires administrator review before student creation.");
        }
      },
    });

    assertCreationLeaseFresh();
    if (!(await isUserDataClassVisibleToActor(scopeCtx, authUser.id, service, session.user.id))) {
      await compensateFailedStudentProvisioning(service, { userId: authUser.id, institutionId });
      throw new AppError("FORBIDDEN", "The student identity could not be verified in your data scope. Contact an administrator.");
    }
    const actorRole = (session.roles[0] ?? "MODULE_ADMIN") as RoleCode;

    // Service-role insert after explicit server authz, campus, REAL/TEST scope, and identity
    // conflict validation — authenticated RLS on student_profiles restricts writes to Global
    // Super Admin only and triggers 42501 for campus-scoped Academics Admins after Auth invite.
    const { data, error } = await service
      .from("student_profiles")
      .insert({
        institution_id: institutionId,
        current_campus_id: actorCampusId,
        user_id: authUser.id,
        register_number: parsed.data.registerNumber,
        full_name: parsed.data.fullName,
        official_email: parsed.data.officialEmail,
        mobile: parsed.data.mobile,
        status: parsed.data.status,
        created_by: session.user.id,
        updated_by: session.user.id,
      })
      .select("*")
      .single();
    if (error) {
      const { data: racedExisting } = await service
        .from("student_profiles")
        .select("id")
        .eq("institution_id", institutionId)
        .eq("user_id", authUser.id)
        .maybeSingle();

      if (racedExisting?.id) {
        throw new AppError("CONFLICT", "A student with this official email already exists.", {
          fieldErrors: { officialEmail: "This official email is already linked to a student profile." },
        });
      }

      assertCreationLeaseFresh();
      const compensated = await compensateFailedStudentProvisioning(service, {
        userId: authUser.id,
        institutionId,
      });

      if (error.code === "23505") {
        throw new AppError("CONFLICT", "A student with this register number or email already exists.", {
          fieldErrors: { registerNumber: "Verify register number and email are unique." },
        });
      }

      try {
        await writeAuditLog({
          institutionId,
          actorUserId: session.user.id,
          actorRole,
          action: "STUDENT_CREATION_FAILED",
          entityType: "USER",
          entityId: authUser.id,
          after: {
            register_number: parsed.data.registerNumber,
            campus_id: actorCampusId,
            compensated,
          },
          reason:
            compensated
              ? "Student profile insert failed after identity provisioning; account access deactivated pending retry."
              : "Student profile insert failed; compensation could not be confirmed and requires administrator review.",
        });
      } catch (auditErr) {
        logger.error("Student create failure audit failed", {
          code: auditErr instanceof Error ? auditErr.name : "AUDIT",
        });
      }

      logger.error("Student create failed", { code: error.code });
      throw new AppError(
        "INTERNAL_ERROR",
        compensated
          ? "The student profile could not be saved. Account access has been held inactive; retry to complete student creation without another invitation."
          : "The student profile could not be saved and account recovery could not be confirmed. Contact an administrator before retrying.",
        {
          fieldErrors: {
            failureCode: "STUDENT_PROFILE_PROVISION_FAILED",
            resolvedUserId: authUser.id,
            authProvisioned: "true",
            delivery: authUser.delivery,
          },
        },
      );
    }

    await syncAppUserStatus({
      userId: authUser.id,
      institutionId,
      status: userStatusForStudent(parsed.data.status),
      fullName: parsed.data.fullName,
      phone: parsed.data.mobile,
    });
    await Promise.all([
      writeAuditLog({
        institutionId,
        actorUserId: session.user.id,
        actorRole,
        action: "STUDENT_CREATED",
        entityType: "STUDENT_PROFILE",
        entityId: data.id,
        after: {
          register_number: data.register_number,
          status: data.status,
          current_campus_id: actorCampusId,
          recovered_partial_identity: Boolean(recoverableUserId),
        },
      }),
      writeAuditLog({
        institutionId,
        actorUserId: session.user.id,
        actorRole,
        action: "USER_ROLE_ASSIGNED",
        entityType: "USER",
        entityId: authUser.id,
        after: { role: "STUDENT" },
      }),
    ]);
    return data as StudentProfile & { current_campus_id: string };
  } finally {
    try {
      const { error: releaseError } = await service.rpc("finalize_student_auth_invite_lease", {
        p_institution_id: institutionId,
        p_normalized_email: creationLeaseKey,
        p_lease_token: claim.lease_token,
        // FAILED releases this workflow-only key immediately; it never represents mail.
        p_outcome: "FAILED",
        p_cooldown_seconds: 0,
      });
      if (releaseError) logger.error("Student creation lock release failed", { code: releaseError.code });
    } catch {
      logger.error("Student creation lock release failed", { code: "LEASE_RELEASE_FAILED" });
    }
  }
}

/** Student-owned contact fields only — never programme/batch/semester/section. */
export async function updateOwnStudentProfile(input: { mobile?: string | null }) {
  requireConfigured();
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: loadError } = await supabase
    .from("student_profiles")
    .select("id, user_id, mobile, institution_id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (loadError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Student profile was not found.");
  assertOwnsStudent(session.user.id, before.user_id);

  const mobileCheck = validateProfilePhoneInput(input.mobile, {
    required: true,
    fieldLabel: "Mobile number",
  });
  if (!mobileCheck.ok) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { mobile: mobileCheck.message },
    });
  }
  const mobile = mobileCheck.value;

  const { data, error } = await supabase
    .from("student_profiles")
    .update({ mobile, updated_by: session.user.id })
    .eq("id", before.id)
    .eq("user_id", session.user.id)
    .select("*")
    .single();
  if (error) throw new AppError("INTERNAL_ERROR");

  await writeAuditLog({
    institutionId: before.institution_id,
    actorUserId: session.user.id,
    actorRole: "STUDENT",
    action: "STUDENT_UPDATED",
    entityType: "STUDENT_PROFILE",
    entityId: before.id,
    before: { mobile: before.mobile },
    after: { mobile: data.mobile },
    metadata: { self_service: true, fields: ["mobile"] },
  });
  return data as StudentProfile;
}

export async function updateStudent(id: string, input: unknown) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const parsed = studentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("student_profiles")
    .select("*")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");

  if (
    parsed.data.registerNumber.trim().toLowerCase() !==
    String(before.register_number ?? "").trim().toLowerCase()
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Register number is locked after creation to preserve academic traceability.",
      { fieldErrors: { registerNumber: "Register number cannot be modified after creation." } },
    );
  }
  if (
    before.user_id &&
    parsed.data.officialEmail.trim().toLowerCase() !==
      String(before.official_email ?? "").trim().toLowerCase()
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Official email is linked to the student's login account and cannot be modified here.",
      { fieldErrors: { officialEmail: "Official email cannot be changed after provisioning." } },
    );
  }

  const { data, error } = await supabase
    .from("student_profiles")
    .update({
      register_number: before.register_number,
      full_name: parsed.data.fullName,
      official_email: before.user_id ? before.official_email : parsed.data.officialEmail,
      mobile: parsed.data.mobile,
      status: parsed.data.status,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "A student with this register number or email already exists.");
    }
    if (error.code === "42501" || error.code === "PGRST116") {
      logger.error("Student update denied by RLS or scope", { code: error.code });
      throw new AppError(
        "FORBIDDEN",
        "You do not have permission to update this student in your current campus scope.",
      );
    }
    logger.error("Student update failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to update student. Please try again.");
  }
  await syncAppUserStatus({
    userId: data.user_id,
    institutionId: session.user.institution_id,
    status: userStatusForStudent(parsed.data.status),
    fullName: parsed.data.fullName,
  });
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "STUDENT_UPDATED",
    entityType: "STUDENT_PROFILE",
    entityId: id,
    before: {
      register_number: before.register_number,
      full_name: before.full_name,
      mobile: before.mobile,
      status: before.status,
    },
    after: {
      register_number: data.register_number,
      full_name: data.full_name,
      mobile: data.mobile,
      status: data.status,
    },
  });
  return data as StudentProfile;
}

export async function setStudentStatus(input: unknown) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const parsed = studentStatusSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid status.");
  }
  const actorCampusId = await resolveActorCampusId();
  const actorRole: RoleCode = isGlobalSuperAdminRole(session.roles)
    ? "SUPER_ADMIN"
    : "MODULE_ADMIN";
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("student_profiles")
    .select("id, user_id, status, current_campus_id")
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) {
    throw new AppError("NOT_FOUND", "Student record not found in your active campus scope.");
  }
  if (
    !isGlobalSuperAdminRole(session.roles) &&
    actorCampusId &&
    before.current_campus_id &&
    String(before.current_campus_id) !== actorCampusId
  ) {
    throw new AppError(
      "FORBIDDEN",
      "You can only manage students belonging to your active campus.",
    );
  }
  const { data, error } = await supabase
    .from("student_profiles")
    .update({ status: parsed.data.status, updated_by: session.user.id })
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .select("id, user_id, status")
    .single();
  if (error) {
    logger.error("Student status update failed", { code: error.code });
    if (error.code === "42501" || error.code === "PGRST116") {
      throw new AppError(
        "FORBIDDEN",
        "You do not have permission to update this student in your current campus scope.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Unable to update student status. Please try again.");
  }
  if (data.user_id) {
    await syncAppUserStatus({
      userId: data.user_id,
      institutionId: session.user.institution_id,
      status: userStatusForStudent(parsed.data.status),
    });
  }
  const { invalidateCampusStudentCountCache } = await import(
    "@/server/services/people/campus-scoped-counts"
  );
  invalidateCampusStudentCountCache({
    actorUserId: session.user.id,
    institutionId: session.user.institution_id,
  });
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole,
    action: "STUDENT_STATUS_CHANGED",
    entityType: "STUDENT_PROFILE",
    entityId: parsed.data.id,
    before: { status: before.status },
    after: { status: data.status },
  });
  if (data.user_id) {
    await writeAuditLog({
      institutionId: session.user.institution_id,
      actorUserId: session.user.id,
      actorRole,
      action: "USER_STATUS_CHANGED",
      entityType: "USER",
      entityId: data.user_id,
      after: { status: userStatusForStudent(parsed.data.status) },
    });
  }
  return data;
}

async function assertUniqueStudent(
  supabase: ServiceClient,
  institutionId: string,
  registerNumber: string,
  email: string,
) {
  const [registerRes, emailRes] = await Promise.all([
    supabase
      .from("student_profiles")
      .select("id")
      .eq("institution_id", institutionId)
      .ilike("register_number", escapeLikePattern(registerNumber))
      .maybeSingle(),
    supabase
      .from("student_profiles")
      .select("id")
      .eq("institution_id", institutionId)
      .ilike("official_email", escapeLikePattern(email))
      .maybeSingle(),
  ]);
  if (registerRes.error || emailRes.error) {
    logger.error("Student uniqueness verification failed", {
      code: registerRes.error?.code ?? emailRes.error?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const fieldErrors: Record<string, string> = {};
  if (registerRes.data) {
    fieldErrors.registerNumber = "This register number is already in use.";
  }
  if (emailRes.data) {
    fieldErrors.officialEmail = "This official email is already linked to a student profile.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    const message =
      fieldErrors.registerNumber && fieldErrors.officialEmail
        ? "A student with this register number and email already exists."
        : fieldErrors.registerNumber
          ? "A student with this register number already exists."
          : "A student with this official email already exists.";
    throw new AppError("CONFLICT", message, { fieldErrors });
  }
}
