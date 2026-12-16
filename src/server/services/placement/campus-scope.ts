import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  listActiveCampuses,
  loadSuperAdminCampusView,
  resolveActorCampusIdForSession,
} from "@/server/services/campuses/access";
import { isGlobalSuperAdminRole } from "@/types/roles";

export type PlacementSelectedCampusContext = {
  campusId: string | null;
  campusCode: string | null;
};

type AuthedClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

/**
 * Resolves the server-validated selected campus for Placements staff.
 * - Global Super Admin: returns the cookie/query selected campus, or { null, null } when viewing "All Campuses".
 * - Placements Admin / Placements Coordinator: returns the single authorized campus or
 *   cookie ∩ active campuses (failing closed with AppError if zero or unselected/unauthorized).
 */
export async function resolvePlacementSelectedCampusContext(
  session: SessionUser,
  options?: { requireCode?: boolean; supabase?: AuthedClient },
): Promise<PlacementSelectedCampusContext> {
  if (isGlobalSuperAdminRole(session.roles)) {
    const view = await loadSuperAdminCampusView();
    if (!view?.selected) {
      return { campusId: null, campusCode: null };
    }
    return {
      campusId: view.selected.id,
      campusCode: view.selected.code,
    };
  }

  const campusId = await resolveActorCampusIdForSession(session);
  if (!options?.requireCode) {
    return { campusId, campusCode: null };
  }

  const activeCampuses = await listActiveCampuses();
  const matched = activeCampuses.find((campus) => campus.id === campusId);
  if (matched?.code) {
    return { campusId, campusCode: matched.code };
  }

  const supabase = options.supabase ?? (await createAuthenticatedServerClient());
  const { data, error } = await supabase
    .from("campuses")
    .select("code")
    .eq("id", campusId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Placement campus code lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Campus context could not be verified.");
  }
  if (!data?.code) {
    throw new AppError("FORBIDDEN", "Selected campus is not available in your institution.");
  }
  return { campusId, campusCode: String(data.code) };
}

const PLACEMENT_SCOPE_CACHE_TTL_MS = 30_000;
const regScopeCache = new Map<
  string,
  { at: number; value: { registrationIds: Set<string>; studentIds: Set<string> } }
>();
const identityScopeCache = new Map<string, { at: number; value: Set<string> }>();

/**
 * Loads student_id values belonging to the selected campus for a given drive
 * (or across drives when driveId is omitted), anchored on placement_registrations.
 * Cached 30s per institution + campus + drive to eliminate repeated 10k-row scans.
 */
export async function loadCampusRegisteredStudentIds(
  supabase: AuthedClient,
  institutionId: string,
  campusId: string,
  driveId?: string,
): Promise<{ registrationIds: Set<string>; studentIds: Set<string> }> {
  const cacheKey = `${institutionId}:${campusId}:${driveId ?? ""}`;
  const hit = regScopeCache.get(cacheKey);
  if (hit && Date.now() - hit.at <= PLACEMENT_SCOPE_CACHE_TTL_MS) {
    return {
      registrationIds: new Set(hit.value.registrationIds),
      studentIds: new Set(hit.value.studentIds),
    };
  }
  const startedAt = Date.now();
  const registrationIds = new Set<string>();
  const studentIds = new Set<string>();
  const pageSize = 5000;
  for (let from = 0; ; from += pageSize) {
    let req = supabase
      .from("placement_registrations")
      .select("id, student_id")
      .eq("institution_id", institutionId)
      .eq("campus_id", campusId)
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (driveId) {
      req = req.eq("drive_id", driveId);
    }
    const { data, error } = await req;
    if (error) {
      logger.error("Placement campus registration scope lookup failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    const batch = data ?? [];
    for (const row of batch) {
      if (row.id) registrationIds.add(String(row.id));
      if (row.student_id) studentIds.add(String(row.student_id));
    }
    if (batch.length < pageSize) break;
  }
  const value = { registrationIds, studentIds };
  regScopeCache.set(cacheKey, { at: Date.now(), value });
  const durationMs = Date.now() - startedAt;
  if (durationMs >= 1_500) {
    logger.warn("Placement campus registration scope slow", { durationMs, count: registrationIds.size });
  }
  return {
    registrationIds: new Set(registrationIds),
    studentIds: new Set(studentIds),
  };
}

/**
 * Loads active placement_student_qualifications identity IDs matching a campus code
 * ('ALU' | 'MUST') plus any registered student_ids with that campus_id.
 */
export async function loadCampusScopedIdentityIds(
  supabase: AuthedClient,
  institutionId: string,
  campus: { campusId: string; campusCode: string },
  driveId?: string,
): Promise<Set<string>> {
  const cacheKey = `${institutionId}:${campus.campusId}:${campus.campusCode}:${driveId ?? ""}`;
  const hit = identityScopeCache.get(cacheKey);
  if (hit && Date.now() - hit.at <= PLACEMENT_SCOPE_CACHE_TTL_MS) {
    return new Set(hit.value);
  }
  const [regScope, qualRes] = await Promise.all([
    loadCampusRegisteredStudentIds(supabase, institutionId, campus.campusId, driveId),
    supabase
      .from("placement_student_qualifications")
      .select("placement_identity_id, student_id")
      .eq("institution_id", institutionId)
      .eq("campus", campus.campusCode)
      .limit(10000),
  ]);
  if (qualRes.error) {
    logger.error("Placement qualification campus scope lookup failed", {
      code: qualRes.error.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const ids = new Set<string>(regScope.studentIds);
  for (const row of qualRes.data ?? []) {
    if (row.placement_identity_id) ids.add(String(row.placement_identity_id));
    if (row.student_id) ids.add(String(row.student_id));
  }
  identityScopeCache.set(cacheKey, { at: Date.now(), value: ids });
  return new Set(ids);
}
