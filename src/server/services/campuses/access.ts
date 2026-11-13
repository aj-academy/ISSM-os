import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import {
  CAMPUS_COOKIE,
  resolveAssignedCampusIndicator,
  resolveCampusView,
  type CampusOption,
  type CampusView,
} from "@/lib/campus/view-context";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser, requireGlobalSuperAdmin } from "@/server/authz/require-user";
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

export async function listActiveCampuses(): Promise<CampusOption[]> {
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
}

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

/**
 * Campus copied onto users created by this actor.
 * Request campus ids are ignored. Global Super Admin must already have an
 * explicit validated selection. A normal actor uses their single ACTIVE row.
 */
export async function resolveActorCampusId(): Promise<string> {
  const session = await requireActiveUser();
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

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("user_campus_access")
    .select("campus_id")
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE");

  if (error) {
    logger.error("Failed to resolve actor campus", { code: error.code });
    throw new AppError("FORBIDDEN", "Your campus assignment is required before creating users.");
  }
  const rows = data ?? [];
  if (rows.length > 1) {
    throw new AppError("FORBIDDEN", "Campus access is ambiguous and cannot be used.");
  }
  const campusId = rows[0]?.campus_id;
  if (!campusId) {
    throw new AppError("FORBIDDEN", "Your campus assignment is required before creating users.");
  }
  return campusId as string;
}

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
 * Read-only label for the caller's one ACTIVE user_campus_access row.
 * Global Super Admin is excluded so the cookie switcher is not reused.
 */
export async function loadStaffCampusIndicator(): Promise<CampusView | null> {
  const session = await requireActiveUser();
  if (isGlobalSuperAdminRole(session.roles)) return null;
  let campusId: string;
  try {
    campusId = await resolveActorCampusId();
  } catch (error) {
    if (isAppError(error)) return null;
    throw error;
  }
  return resolveAssignedCampusIndicator(
    await loadCampusOptionById(campusId, session.user.institution_id),
  );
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
 * Global Super Admin keeps the cookie selector. Students use their profile campus.
 * Every other role gets the read-only staff assignment. Campus is not an awarding university.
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
