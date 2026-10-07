import "server-only";

import { writeAuditLog } from "@/server/audit/write-audit";
import { AppError } from "@/lib/errors/app-error";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { logger } from "@/lib/logger/logger";
import { isOsModule, type OsModule } from "@/lib/modules/catalog";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  assignModuleAdmin,
  grantModuleAccessForUser,
} from "@/server/services/global-admin/platform-access";
import {
  ensureAuthAppUser,
  syncAppUserStatus,
  type AuthIdentityDelivery,
} from "@/server/services/user-provisioning/provision";
import type { RoleCode } from "@/types/roles";

export type PlatformInviteInput = {
  fullName: string;
  email: string;
  phone?: string | null;
  modules: OsModule[];
  /** Modules for which MODULE_ADMIN should be assigned after access grant. */
  moduleAdminFor: OsModule[];
};

export type PlatformInviteResult = {
  userId: string;
  email: string;
  delivery: AuthIdentityDelivery;
  reused: boolean;
  provisioned: boolean;
  modules: OsModule[];
  moduleAdminFor: OsModule[];
  message: string;
};

function inviteSuccessMessage(
  delivery: AuthIdentityDelivery,
  reused: boolean,
  modules: OsModule[],
): string {
  const moduleNote =
    modules.length > 0
      ? ` Module access: ${modules.join(", ")}.`
      : " No module access was granted yet.";
  if (reused || delivery === "REUSED") {
    return `Existing account linked.${moduleNote} No duplicate identity created.`;
  }
  if (delivery === "INVITE_FALLBACK_NO_EMAIL") {
    return `Account created.${moduleNote} Invite email could not be delivered. Ask the user to use Forgot Password.`;
  }
  return `Invite sent. The user sets their own password from the email.${moduleNote}`;
}

/**
 * Platform onboarding for Super Admin:
 * invite/link identity → optional module access → optional Module Admin.
 * Never creates or returns passwords. Does not assign Faculty/Student/Admissions staff roles.
 */
export async function invitePlatformUser(input: PlatformInviteInput): Promise<PlatformInviteResult> {
  const session = await requireGlobalSuperAdmin();

  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (!fullName) throw new AppError("VALIDATION_ERROR", "Full name is required.");
  if (!email || !email.includes("@")) {
    throw new AppError("VALIDATION_ERROR", "A valid email is required.");
  }

  const modules = [...new Set(input.modules.filter(isOsModule))];
  const moduleAdminFor = [...new Set(input.moduleAdminFor.filter(isOsModule))].filter((module) =>
    modules.includes(module),
  );

  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "User provisioning requires a configured development Supabase project.",
    );
  }

  const identity = await ensureAuthAppUser({
    email,
    fullName,
    institutionId: session.user.institution_id,
    inviteRedirectModule: modules[0] ?? "ACADEMICS",
  });

  await syncAppUserStatus({
    userId: identity.id,
    institutionId: session.user.institution_id,
    status: "ACTIVE",
    fullName,
    phone: input.phone ?? null,
  });

  const service = createServiceRoleClient();
  const { data: appUser, error: appUserError } = await service
    .from("users")
    .select("id, institution_id, status")
    .eq("id", identity.id)
    .maybeSingle();
  if (appUserError || !appUser) {
    throw new AppError("INTERNAL_ERROR", "The application user record was not created.");
  }
  if (appUser.institution_id !== session.user.institution_id) {
    throw new AppError(
      "FORBIDDEN",
      "This email belongs to a user in another institution and cannot be invited here.",
    );
  }

  for (const osModule of modules) {
    await grantModuleAccessForUser({ userId: identity.id, module: osModule });
  }

  for (const osModule of moduleAdminFor) {
    if (identity.id === session.user.id) {
      throw new AppError("VALIDATION_ERROR", "You cannot assign yourself as a module admin.");
    }
    try {
      await assignModuleAdmin({ userId: identity.id, module: osModule });
    } catch (error) {
      logger.error("Module admin assign during invite failed", {
        module: osModule,
        message: error instanceof Error ? error.message : "unknown",
      });
      throw error;
    }
  }

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "GLOBAL_SUPER_ADMIN" as RoleCode,
    action: "PLATFORM_USER_INVITED",
    entityType: "USER",
    entityId: identity.id,
    after: {
      email,
      modules,
      module_admin_for: moduleAdminFor,
      delivery: identity.delivery,
      reused: identity.reused,
      provisioned: identity.provisioned,
    },
    metadata: {
      full_name: fullName,
      phone_provided: Boolean(input.phone),
    },
  });

  return {
    userId: identity.id,
    email: identity.email,
    delivery: identity.delivery,
    reused: identity.reused,
    provisioned: identity.provisioned,
    modules,
    moduleAdminFor,
    message: inviteSuccessMessage(identity.delivery, identity.reused, modules),
  };
}
