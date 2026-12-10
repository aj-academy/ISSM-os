import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import {
  CAMPUS_COOKIE,
  resolveAssignedCampusIndicator,
  resolveAuthorizedOperationalCampusId,
  resolveCampusView,
  type CampusOption,
  type CampusView,
} from "@/lib/campus/view-context";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser, requireGlobalSuperAdmin, type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { isGlobalSuperAdminRole } from "@/types/roles";

function mapCampus(row: {
  id: string;
  code: string;
  name: string;
  display_order: number | null;
  status: string;
}): CampusOption {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    displayOrder: Number(row.display_order ?? 0),
    status: row.status,
  };
}

export const listActiveCampuses = cache(async (): Promise<CampusOption[]> => {
  if (!isPublicSupabaseConfigured()) return [];
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("campuses")
    .select("id, code, name, display_order, status")
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("display_order", { ascending: true });
  if (error) {
    logger.error("Failed to list active campuses", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Campuses could not be loaded.");
  }
  return (data ?? []).map((row) => mapCampus(row));
});

export async function listInstitutionCampuses(): Promise<CampusOption[]> {
  const session = await requireGlobalSuperAdmin();
  if (!isPublicSupabaseConfigured()) return [];
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("campuses")
    .select("id, code, name, display_order, status")
    .eq("institution_id", session.user.institution_id)
    .order("display_order", { ascending: true });
  if (error) {
    logger.error("Failed to list campuses", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Campuses could not be loaded.");
  }
  return (data ?? []).map((row) => mapCampus(row));
}

/**
 * Validated Super Admin view. Query and cookie are accepted only when the
 * campus is ACTIVE in the caller's institution. No first-campus fallback.
 */
export async function loadSuperAdminCampusView(
  requestedCampusId?: string | null,
): Promise<CampusView | null> {
  const session = await requireActiveUser();
  if (!isGlobalSuperAdminRole(session.roles)) return null;
  const campuses = await listActiveCampuses();
  const cookieStore = await cookies();
  const cookieCampusId = cookieStore.get(CAMPUS_COOKIE)?.value ?? null;
  const view = resolveCampusView({
    isGlobalSuperAdmin: true,
    campuses,
    requestedCampusId,
    cookieCampusId,
  });
  return view;
}

async function loadAuthorizedCampusIdsForSession(session: SessionUser): Promise<string[]> {
  if (Array.isArray(session.activeCampusIds) && session.activeCampusIds.length > 0) {
    return session.activeCampusIds.filter(Boolean);
  }
  const { loadActiveCampusAccessRowsForUser } = await import(
    "@/server/services/campuses/session-campus-prefetch"
  );
  const prefetched = await loadActiveCampusAccessRowsForUser(session.user.id);
  if (prefetched.errorCode) {
    logger.error("Failed to resolve actor campus memberships", { code: prefetched.errorCode });
    throw new AppError("FORBIDDEN", "Your campus assignment is required before creating users.");
  }
  return prefetched.rows
    .filter((row) => row.institution_id === session.user.institution_id)
    .map((row) => row.campus_id)
    .filter(Boolean);
}

async function loadAuthorizedCampusIdsForActor(): Promise<string[]> {
  return loadAuthorizedCampusIdsForSession(await requireActiveUser());
}

/**
 * Operational campus resolver reusing an already-validated SessionUser.
 * Avoids a duplicate requireActiveUser() round-trip in Route Handlers where React cache() is not shared.
 * Authorization = ACTIVE membership set. Selection = cookie ∩ memberships.
 */
export async function resolveActorCampusIdForSession(session: SessionUser): Promise<string> {
  if (isGlobalSuperAdminRole(session.roles)) {
    const view = await loadSuperAdminCampusView();
    if (!view?.selected) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Select a campus before creating campus-scoped users.",
      );
    }
    return view.selected.id;
  }

  const authorized = await loadAuthorizedCampusIdsForSession(session);
  if (authorized.length === 0) {
    throw new AppError("FORBIDDEN", "Your campus assignment is required before creating users.");
  }
  if (authorized.length === 1) {
    return authorized[0]!;
  }

  const cookieStore = await cookies();
  const cookieCampusId = cookieStore.get(CAMPUS_COOKIE)?.value ?? null;
  const selected = resolveAuthorizedOperationalCampusId({
    authorizedCampusIds: authorized,
    cookieCampusId,
  });
  if (!selected) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Select an authorized campus before continuing.",
    );
  }
  return selected;
}

/**
 * Request-scoped operational campus (React cache).
 * Authorization = ACTIVE membership set. Selection = cookie ∩ memberships.
 * Never shared across HTTP requests or users.
 */
export const resolveActorCampusId = cache(async (): Promise<string> => {
  const session = await requireActiveUser();
  return resolveActorCampusIdForSession(session);
});

async function loadCampusOptionById(
  campusId: string,
  institutionId: string,
): Promise<CampusOption | null> {
  if (!isPublicSupabaseConfigured()) return null;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("campuses")
    .select("id, code, name, display_order, status")
    .eq("id", campusId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error || !data) return null;
  return mapCampus(data);
}

/**
 * Staff campus chrome: indicator for one membership; selector for multi-membership.
 * Global Super Admin is excluded (uses loadSuperAdminCampusView).
 */
export async function loadStaffCampusIndicator(): Promise<CampusView | null> {
  const session = await requireActiveUser();
  if (isGlobalSuperAdminRole(session.roles)) return null;

  let authorized: string[];
  try {
    authorized = await loadAuthorizedCampusIdsForActor();
  } catch (error) {
    if (isAppError(error)) return null;
    throw error;
  }
  if (authorized.length === 0) return null;

  if (authorized.length === 1) {
    return resolveAssignedCampusIndicator(
      await loadCampusOptionById(authorized[0]!, session.user.institution_id),
    );
  }

  const campuses = (await listActiveCampuses()).filter((campus) =>
    authorized.includes(campus.id),
  );
  const cookieStore = await cookies();
  const cookieCampusId = cookieStore.get(CAMPUS_COOKIE)?.value ?? null;
  return resolveCampusView({
    isGlobalSuperAdmin: false,
    allowStaffSelector: true,
    campuses,
    cookieCampusId,
  });
}

/**
 * Handover does not copy a campus assignment onto the student login.
 * The badge reads student_profiles.current_campus_id.
 */
export async function loadStudentCampusIndicator(): Promise<CampusView | null> {
  const session = await requireActiveUser();
  if (!isPublicSupabaseConfigured()) return null;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_profiles")
    .select("current_campus_id")
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id);
  const rows = (data ?? []) as { current_campus_id?: string | null }[];
  if (error || rows.length !== 1) return null;
  const campusId = rows[0]?.current_campus_id;
  if (!campusId) return null;
  return resolveAssignedCampusIndicator(
    await loadCampusOptionById(campusId, session.user.institution_id),
  );
}

/**
 * Dashboard campus chrome (request-scoped).
 * Global Super Admin and multi-campus staff use the cookie selector.
 * Single-campus staff get a read-only indicator. Students use profile campus.
 */
export const loadDashboardCampusView = cache(
  async (roleLabel: string): Promise<CampusView | null> => {
    try {
      if (roleLabel === "Global Super Admin") return await loadSuperAdminCampusView();
      if (roleLabel === "Student") return await loadStudentCampusIndicator();
      return await loadStaffCampusIndicator();
    } catch (error) {
      logger.error("Failed to load dashboard campus view", {
        code: isAppError(error) ? error.code : "unknown",
      });
      return null;
    }
  },
);

function mapCampusGrantError(message: string | undefined) {
  if (message?.includes("CAMPUS_MISMATCH") || message?.includes("CAMPUS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You cannot assign a user to another campus.");
  }
  if (message?.includes("CAMPUS_ACCESS_AMBIGUOUS")) {
    throw new AppError("FORBIDDEN", "Campus access is ambiguous and cannot be used.");
  }
  if (message?.includes("CAMPUS_INACTIVE")) {
    throw new AppError("VALIDATION_ERROR", "That campus is inactive.");
  }
  if (message?.includes("CAMPUS_NOT_FOUND")) {
    throw new AppError("FORBIDDEN", "That campus is not available.");
  }
  if (message?.includes("CAMPUS_REQUIRED") || message?.includes("CAMPUS_CONTEXT_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "Select a campus before creating campus-scoped users.");
  }
  if (message?.includes("GSA_CAMPUS_NOT_STORED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Global Super Admin access covers every campus and is not stored as a campus assignment.",
    );
  }
  if (message?.includes("CAMPUS_MODULE_FORBIDDEN") || message?.includes("CAMPUS_MODULE_REQUIRED")) {
    throw new AppError("FORBIDDEN", "You cannot assign campus access outside your module.");
  }
  if (message?.includes("FORBIDDEN_SELF_ASSIGN")) {
    throw new AppError("VALIDATION_ERROR", "You cannot change your own campus assignment.");
  }
  if (message?.includes("CAMPUS_LAST_MEMBERSHIP")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "At least one campus membership must remain active.",
    );
  }
  throw new AppError("VALIDATION_ERROR", "Campus could not be assigned to this user.");
}

/** Assigns the actor's server-derived campus for one module's lower-role provisioning. */
export async function grantInheritedCampusAccess(
  userId: string,
  module: "ACADEMICS" | "ADMISSIONS" | "PLACEMENTS",
) {
  const campusId = await resolveActorCampusId();
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("grant_user_campus_access", {
    p_user_id: userId,
    p_campus_id: campusId,
    p_module: module,
    p_reason: "Inherited from the creating administrator",
  });
  if (error) {
    logger.error("grant_user_campus_access failed", { code: error.code });
    mapCampusGrantError(error.message);
  }
}

export async function updateCampus(input: {
  campusId: string;
  name: string;
  displayOrder: number;
  status: "ACTIVE" | "INACTIVE";
}) {
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("update_campus", {
    p_campus_id: input.campusId,
    p_name: input.name,
    p_display_order: input.displayOrder,
    p_status: input.status,
    p_reason: null,
  });
  if (error) {
    logger.error("update_campus failed", { code: error.code });
    if (error.message?.includes("CAMPUS_IN_USE")) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Deactivate this campus only after its active staff assignments are closed.",
      );
    }
    if (error.message?.includes("CAMPUS_NAME_REQUIRED")) {
      throw new AppError("VALIDATION_ERROR", "Campus name is required.");
    }
    if (error.message?.includes("FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "Only a Global Super Admin can manage campuses.");
    }
    throw new AppError("VALIDATION_ERROR", "Campus could not be updated.");
  }
}
