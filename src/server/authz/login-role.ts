import "server-only";

import { cache } from "react";
import type { OsModule } from "@/lib/modules/catalog";
import type { LoginRoleCode } from "@/lib/auth/login-roles";
import { isLoginRoleForModule } from "@/lib/auth/login-roles";
import { AppError } from "@/lib/errors/app-error";
import type { SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { hasModuleAdminFor, isGlobalSuperAdminRole } from "@/types/roles";
import { ADMISSIONS_STAFF_ROLES, type AdmissionsStaffRole } from "@/types/admissions";

function isAdmissionsStaffRole(code: string): code is AdmissionsStaffRole {
  return (ADMISSIONS_STAFF_ROLES as readonly string[]).includes(code);
}

function hasPlacementCoordinator(session: SessionUser): boolean {
  return (
    session.roles.includes("PLACEMENT_COORDINATOR") ||
    session.moduleRoles.some(
      (row) => row.module.toUpperCase() === "PLACEMENTS" && row.role === "PLACEMENT_COORDINATOR",
    )
  );
}

/**
 * One ACTIVE admissions membership select per request (React cache).
 * Used by login role probes and post-login landing to avoid N+1 maybeSingle calls.
 */
export const listActiveAdmissionsStaffRolesForUser = cache(
  async (userId: string): Promise<AdmissionsStaffRole[]> => {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("admissions_staff_memberships")
      .select("role_code")
      .eq("user_id", userId)
      .eq("status", "ACTIVE");

    if (error) {
      throw new AppError("INTERNAL_ERROR", "Admissions access could not be checked. Please retry.", { cause: error });
    }

    const allowed = new Set<string>(ADMISSIONS_STAFF_ROLES);
    const roles: AdmissionsStaffRole[] = [];
    for (const row of data ?? []) {
      const code = String(row.role_code ?? "");
      if (allowed.has(code)) {
        roles.push(code as AdmissionsStaffRole);
      }
    }
    return roles;
  },
);

/**
 * Verify the browser-requested role against the authenticated user's real grants.
 * Never elevates. Returns false when the requested role is not held for the module.
 */
export async function userHasRequestedModuleRole(
  session: SessionUser,
  moduleCode: OsModule,
  requestedRole: string,
): Promise<boolean> {
  if (!isLoginRoleForModule(moduleCode, requestedRole)) {
    return false;
  }

  const role = requestedRole as LoginRoleCode;

  // Global Super Admin may enter any module admin workspace when selecting Admin / Placement Head.
  if (isGlobalSuperAdminRole(session.roles) && role === "MODULE_ADMIN") {
    return true;
  }

  if (role === "MODULE_ADMIN") {
    return hasModuleAdminFor(session.moduleRoles, moduleCode);
  }

  if (moduleCode === "ACADEMICS") {
    if (role === "FACULTY_COORDINATOR" || role === "FACULTY" || role === "STUDENT") {
      return session.roles.includes(role);
    }
  }

  if (moduleCode === "PLACEMENTS") {
    if (role === "PLACEMENT_COORDINATOR") {
      return hasPlacementCoordinator(session);
    }
    if (role === "STUDENT") {
      return session.roles.includes("STUDENT");
    }
  }

  if (moduleCode === "ADMISSIONS" && isAdmissionsStaffRole(role)) {
    const roles = await listActiveAdmissionsStaffRolesForUser(session.user.id);
    return roles.includes(role);
  }

  return false;
}
