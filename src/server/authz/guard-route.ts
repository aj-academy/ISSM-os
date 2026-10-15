import { redirect } from "next/navigation";
import { isAppError } from "@/lib/errors/app-error";
import { type OsModule } from "@/lib/modules/catalog";
import { MODULE_LOGIN, moduleDeniedPath } from "@/lib/modules/paths";
import { requireAcademicRole, requireModule, requireModuleRole } from "@/server/authz/modules";
import {
  requireCanonicalGlobalSuperAdmin,
  requireGlobalSuperAdmin,
} from "@/server/authz/require-user";
import type { RoleCode } from "@/types/roles";

export async function guardModuleRoute(moduleCode: OsModule) {
  try {
    return await requireModule(moduleCode);
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      redirect(MODULE_LOGIN[moduleCode]);
    }
    redirect(moduleDeniedPath(moduleCode));
  }
}

export async function guardModuleRoleRoute(moduleCode: OsModule, required: RoleCode[]) {
  try {
    return await requireModuleRole(moduleCode, required);
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      redirect(MODULE_LOGIN[moduleCode]);
    }
    if (isAppError(error) && error.safeMessage.includes("ISSM module")) {
      redirect(moduleDeniedPath(moduleCode));
    }
    redirect("/unauthorized");
  }
}

export async function guardAcademicRoleRoute(required: RoleCode[]) {
  try {
    return await requireAcademicRole(required);
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      redirect(MODULE_LOGIN.ACADEMICS);
    }
    if (isAppError(error) && error.safeMessage.includes("ISSM module")) {
      redirect(moduleDeniedPath("ACADEMICS"));
    }
    redirect("/unauthorized");
  }
}

export async function guardRoleRoute(required: RoleCode[]) {
  return guardAcademicRoleRoute(required);
}

export async function guardGlobalSuperAdminRoute() {
  try {
    return await requireGlobalSuperAdmin();
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      redirect("/super-admin/login");
    }
    redirect("/unauthorized");
  }
}

/** Data Protection routes. Does not admit legacy SUPER_ADMIN. */
export async function guardCanonicalGlobalSuperAdminRoute() {
  try {
    return await requireCanonicalGlobalSuperAdmin();
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      redirect("/super-admin/login");
    }
    redirect("/unauthorized");
  }
}
