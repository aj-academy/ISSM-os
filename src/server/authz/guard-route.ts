import { type OsModule } from "@/lib/modules/catalog";
import { requireAcademicRole, requireModule, requireModuleRole } from "@/server/authz/modules";
import {
  requireCanonicalGlobalSuperAdmin,
  requireGlobalSuperAdmin,
} from "@/server/authz/require-user";
import { settleRouteAuthFailure } from "@/server/authz/settle-auth-failure";
import type { RoleCode } from "@/types/roles";

export async function guardModuleRoute(moduleCode: OsModule) {
  try {
    return await requireModule(moduleCode);
  } catch (error) {
    return settleRouteAuthFailure(error, moduleCode);
  }
}

export async function guardModuleRoleRoute(moduleCode: OsModule, required: RoleCode[]) {
  try {
    return await requireModuleRole(moduleCode, required);
  } catch (error) {
    return settleRouteAuthFailure(error, moduleCode);
  }
}

export async function guardAcademicRoleRoute(required: RoleCode[]) {
  try {
    return await requireAcademicRole(required);
  } catch (error) {
    return settleRouteAuthFailure(error, "ACADEMICS");
  }
}

export async function guardRoleRoute(required: RoleCode[]) {
  return guardAcademicRoleRoute(required);
}

export async function guardGlobalSuperAdminRoute() {
  try {
    return await requireGlobalSuperAdmin();
  } catch (error) {
    return settleRouteAuthFailure(error, "GLOBAL");
  }
}

/** Data Protection routes. Does not admit legacy SUPER_ADMIN. */
export async function guardCanonicalGlobalSuperAdminRoute() {
  try {
    return await requireCanonicalGlobalSuperAdmin();
  } catch (error) {
    return settleRouteAuthFailure(error, "GLOBAL");
  }
}
