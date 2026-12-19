"use server";

import { revalidatePath } from "next/cache";
import { resendPlatformUserInvitation } from "@/server/services/global-admin/invite";
import { isOsModule, type OsModule } from "@/lib/modules/catalog";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import {
  assignModuleAdmin,
  getPlatformUserDetail,
  grantModuleAccessForUser,
  listModuleAdmins,
  listPlatformUsers,
  revokeModuleAccess,
  reassignUserCampus,
  syncUserCampusMemberships,
  revokeModuleAdmin,
  setPlatformUserStatus,
  type ModuleAdminRow,
  type PlatformUserDetail,
  type PlatformUserDirectoryRow,
} from "@/server/services/global-admin/platform-access";

export type SuperAdminActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; message: string };

function fail(error: unknown): SuperAdminActionResult<never> {
  if (isAppError(error)) return { ok: false, message: error.safeMessage };
  const safe = toSafeClientError(error);
  return { ok: false, message: safe.message };
}

function revalidateSuperAdmin() {
  revalidatePath("/super-admin/users");
  revalidatePath("/super-admin/module-access");
  revalidatePath("/super-admin/admins");
  revalidatePath("/super-admin/dashboard");
}

function revalidateCampusDependentLayouts() {
  revalidatePath("/academics", "layout");
  revalidatePath("/coordinator", "layout");
  revalidatePath("/faculty", "layout");
  revalidatePath("/placements", "layout");
}

/** GSA-only resend; errors stay visible to the UI for an honest toast. */
export async function resendPlatformUserInvitationAction(
  userId: string,
): Promise<SuperAdminActionResult<{ message: string }>> {
  try {
    const data = await resendPlatformUserInvitation(userId);
    revalidateSuperAdmin();
    return { ok: true, data };
  } catch (error) {
    return fail(error);
  }
}

export async function listPlatformUsersAction(): Promise<
  SuperAdminActionResult<PlatformUserDirectoryRow[]>
> {
  try {
    const data = await listPlatformUsers();
    return { ok: true, data };
  } catch (error) {
    return fail(error);
  }
}

export async function getPlatformUserDetailAction(
  userId: string,
): Promise<SuperAdminActionResult<PlatformUserDetail>> {
  try {
    const data = await getPlatformUserDetail(userId);
    return { ok: true, data };
  } catch (error) {
    return fail(error);
  }
}

export async function grantModuleAccessAction(input: {
  userId: string;
  module: string;
}): Promise<SuperAdminActionResult> {
  try {
    if (!isOsModule(input.module)) return { ok: false, message: "Unknown module." };
    await grantModuleAccessForUser({ userId: input.userId, module: input.module });
    revalidateSuperAdmin();
    return { ok: true, data: undefined };
  } catch (error) {
    return fail(error);
  }
}

export async function revokeModuleAccessAction(input: {
  userId: string;
  module: string;
}): Promise<SuperAdminActionResult> {
  try {
    if (!isOsModule(input.module)) return { ok: false, message: "Unknown module." };
    await revokeModuleAccess({ userId: input.userId, module: input.module });
    revalidateSuperAdmin();
    return { ok: true, data: undefined };
  } catch (error) {
    return fail(error);
  }
}

export async function listModuleAdminsAction(
  module?: string,
): Promise<SuperAdminActionResult<ModuleAdminRow[]>> {
  try {
    const selected = module && isOsModule(module) ? (module as OsModule) : undefined;
    const data = await listModuleAdmins(selected);
    return { ok: true, data };
  } catch (error) {
    return fail(error);
  }
}

export async function assignModuleAdminAction(input: {
  userId: string;
  module: string;
  campusId: string;
  reason?: string;
}): Promise<SuperAdminActionResult> {
  try {
    if (!isOsModule(input.module)) return { ok: false, message: "Unknown module." };
    if (!input.campusId) return { ok: false, message: "Campus is required for a module admin." };
    await assignModuleAdmin({
      userId: input.userId,
      module: input.module,
      campusId: input.campusId,
      reason: input.reason ?? null,
    });
    revalidateSuperAdmin();
    return { ok: true, data: undefined };
  } catch (error) {
    return fail(error);
  }
}

export async function reassignUserCampusAction(input: {
  userId: string;
  campusId: string;
}): Promise<SuperAdminActionResult> {
  try {
    await reassignUserCampus(input);
    revalidateSuperAdmin();
    revalidateCampusDependentLayouts();
    return { ok: true, data: undefined };
  } catch (error) {
    return fail(error);
  }
}

export async function syncUserCampusMembershipsAction(input: {
  userId: string;
  campusIds: string[];
  module?: string;
}): Promise<SuperAdminActionResult> {
  try {
    const targetModule = input.module && isOsModule(input.module) ? input.module : "ACADEMICS";
    await syncUserCampusMemberships({
      userId: input.userId,
      campusIds: input.campusIds,
      mode: "replace",
      module: targetModule,
    });
    revalidateSuperAdmin();
    revalidateCampusDependentLayouts();
    return { ok: true, data: undefined };
  } catch (error) {
    return fail(error);
  }
}

export async function revokeModuleAdminAction(input: {
  userId: string;
  module: string;
  reason?: string;
}): Promise<SuperAdminActionResult> {
  try {
    if (!isOsModule(input.module)) return { ok: false, message: "Unknown module." };
    await revokeModuleAdmin({
      userId: input.userId,
      module: input.module,
      reason: input.reason ?? null,
    });
    revalidateSuperAdmin();
    return { ok: true, data: undefined };
  } catch (error) {
    return fail(error);
  }
}

export async function setPlatformUserStatusAction(input: {
  userId: string;
  status: "ACTIVE" | "INACTIVE";
  reason?: string;
}): Promise<SuperAdminActionResult> {
  try {
    await setPlatformUserStatus({
      userId: input.userId,
      status: input.status,
      reason: input.reason ?? null,
    });
    revalidateSuperAdmin();
    return { ok: true, data: undefined };
  } catch (error) {
    return fail(error);
  }
}
