import "server-only";

import type { OsModule } from "@/lib/modules/catalog";
import type { LoginRoleCode } from "@/lib/auth/login-roles";
import { isLoginRoleForModule } from "@/lib/auth/login-roles";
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
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("admissions_staff_memberships")
      .select("id")
      .eq("user_id", session.user.id)
      .eq("role_code", role)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (error) {
      return false;
    }
    return Boolean(data?.id);
  }

  return false;
}
