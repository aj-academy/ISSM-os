"use server";

import { revalidatePath } from "next/cache";
import { isOsModule, OS_MODULES, type OsModule } from "@/lib/modules/catalog";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import {
  isValidInviteEmail,
  isValidInvitePhone,
  parseInviteModule,
} from "@/lib/super-admin/invite-module-admin-form";
import {
  isOnboardingRoleForModule,
  type ModuleRoleSelection,
} from "@/lib/super-admin/onboarding-roles";
import {
  getPermissionMatrix,
  listGovernanceRoles,
  listModuleCatalogue,
  type GovernanceRoleRow,
  type ModuleCatalogueRow,
  type PermissionMatrixDto,
} from "@/server/services/global-admin/governance";
import {
  invitePlatformUser,
  type PlatformInviteResult,
} from "@/server/services/global-admin/invite";

export type SuperAdminActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; message: string };

function fail(error: unknown): SuperAdminActionResult<never> {
  if (isAppError(error)) return { ok: false, message: error.safeMessage };
  const safe = toSafeClientError(error);
  return { ok: false, message: safe.message };
}

export async function listGovernanceRolesAction(): Promise<
  SuperAdminActionResult<GovernanceRoleRow[]>
> {
  try {
    return { ok: true, data: await listGovernanceRoles() };
  } catch (error) {
    return fail(error);
  }
}

export async function getPermissionMatrixAction(): Promise<
  SuperAdminActionResult<PermissionMatrixDto>
> {
  try {
    return { ok: true, data: await getPermissionMatrix() };
  } catch (error) {
    return fail(error);
  }
}

export async function listModuleCatalogueAction(): Promise<
  SuperAdminActionResult<ModuleCatalogueRow[]>
> {
  try {
    return { ok: true, data: await listModuleCatalogue() };
  } catch (error) {
    return fail(error);
  }
}

export async function invitePlatformUserAction(input: {
  fullName: string;
  email: string;
  phone?: string;
  modules: string[];
  moduleRoles?: Record<string, string>;
  /** @deprecated Prefer moduleRoles. */
  moduleAdminFor?: string[];
  campusId?: string;
  campusIds?: string[];
}): Promise<SuperAdminActionResult<PlatformInviteResult>> {
  try {
    const modules = input.modules.filter(isOsModule) as OsModule[];
    const moduleRoles: ModuleRoleSelection = {};
    for (const osModule of OS_MODULES) {
      const raw = input.moduleRoles?.[osModule];
      if (!raw) continue;
      if (!isOnboardingRoleForModule(osModule, raw)) {
        return { ok: false, message: `Invalid role for ${osModule}.` };
      }
      moduleRoles[osModule] = raw;
    }
    const moduleAdminFor = (input.moduleAdminFor ?? []).filter(isOsModule) as OsModule[];
    const data = await invitePlatformUser({
      fullName: input.fullName,
      email: input.email,
      phone: input.phone ?? null,
      modules,
      moduleRoles,
      moduleAdminFor,
      campusId: input.campusId ?? null,
      campusIds: input.campusIds ?? null,
    });
    revalidatePath("/super-admin/users");
    revalidatePath("/super-admin/module-access");
    revalidatePath("/super-admin/admins");
    revalidatePath("/super-admin/dashboard");
    revalidatePath("/super-admin/audit");
    return { ok: true, data };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Simplified Global Super Admin invite: one module → Module Admin only.
 * Rejects arbitrary role/module payloads; campus is required for Module Admin.
 */
export async function inviteModuleAdminAction(input: {
  fullName: string;
  email: string;
  phone: string;
  module: string;
  campusId: string;
  campusIds?: string[];
}): Promise<SuperAdminActionResult<PlatformInviteResult>> {
  try {
    const fullName = String(input.fullName ?? "").trim();
    const email = String(input.email ?? "").trim();
    const phone = String(input.phone ?? "").trim();
    const campusId = String(input.campusId ?? "").trim();
    const campusIds = Array.isArray(input.campusIds)
      ? [...new Set(input.campusIds.map((id) => String(id ?? "").trim()).filter(Boolean))]
      : [];
    const osModule = parseInviteModule(input.module);

    if (!fullName) return { ok: false, message: "Full name is required." };
    if (!isValidInviteEmail(email)) {
      return { ok: false, message: "Enter a valid email address." };
    }
    if (!isValidInvitePhone(phone)) {
      return { ok: false, message: "Enter a valid mobile number." };
    }
    if (!osModule) {
      return { ok: false, message: "Select a supported module." };
    }
    if (!campusId && campusIds.length === 0) {
      return { ok: false, message: "Campus is required for a module admin." };
    }

    const data = await invitePlatformUser({
      fullName,
      email,
      phone,
      modules: [osModule],
      moduleRoles: { [osModule]: "MODULE_ADMIN" },
      campusId: campusId || campusIds[0] || null,
      campusIds: campusIds.length > 0 ? campusIds : campusId ? [campusId] : null,
    });
    revalidatePath("/super-admin/users");
    revalidatePath("/super-admin/module-access");
    revalidatePath("/super-admin/admins");
    revalidatePath("/super-admin/dashboard");
    revalidatePath("/super-admin/audit");
    return { ok: true, data };
  } catch (error) {
    return fail(error);
  }
}
