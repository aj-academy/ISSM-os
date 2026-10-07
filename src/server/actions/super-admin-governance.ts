"use server";

import { revalidatePath } from "next/cache";
import { isOsModule, type OsModule } from "@/lib/modules/catalog";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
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
  moduleAdminFor: string[];
}): Promise<SuperAdminActionResult<PlatformInviteResult>> {
  try {
    const modules = input.modules.filter(isOsModule) as OsModule[];
    const moduleAdminFor = input.moduleAdminFor.filter(isOsModule) as OsModule[];
    const data = await invitePlatformUser({
      fullName: input.fullName,
      email: input.email,
      phone: input.phone ?? null,
      modules,
      moduleAdminFor,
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
