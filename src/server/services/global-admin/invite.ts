import "server-only";

import { writeAuditLog } from "@/server/audit/write-audit";
import { AppError } from "@/lib/errors/app-error";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { OS_MODULES, isOsModule, type OsModule } from "@/lib/modules/catalog";
import {
  buildInviteNextSteps,
  isOnboardingRoleForModule,
  type ModuleRoleSelection,
  type OnboardingModuleRole,
} from "@/lib/super-admin/onboarding-roles";
import { moduleAccessLabel, moduleRoleLabel } from "@/lib/super-admin/role-labels";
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
  /** One supported role per granted module (empty string / omit = none). */
  moduleRoles?: ModuleRoleSelection;
  /** @deprecated Prefer moduleRoles.MODULE_ADMIN selections. */
  moduleAdminFor?: OsModule[];
  /** Required when any selected role is Module Admin. */
  campusId?: string | null;
};

export type PlatformInviteResult = {
  userId: string;
  email: string;
  delivery: AuthIdentityDelivery;
  reused: boolean;
  provisioned: boolean;
  modules: OsModule[];
  moduleRoles: ModuleRoleSelection;
  nextSteps: string[];
  message: string;
  /** True when identity succeeded but one or more module grants/roles failed. */
  partial: boolean;
  grantedModules: OsModule[];
  failedModules: Array<{ module: OsModule; stage: "access" | "role"; message: string }>;
};

function normalizeModuleRoles(
  modules: OsModule[],
  inputRoles: ModuleRoleSelection | undefined,
  legacyAdmins: OsModule[] | undefined,
): ModuleRoleSelection {
  const roles: ModuleRoleSelection = {};
  for (const osModule of modules) {
    const raw = inputRoles?.[osModule];
    if (raw && isOnboardingRoleForModule(osModule, raw)) {
      roles[osModule] = raw;
      continue;
    }
    if (legacyAdmins?.includes(osModule)) {
      roles[osModule] = "MODULE_ADMIN";
    }
  }
  for (const osModule of OS_MODULES) {
    const raw = inputRoles?.[osModule];
    if (!raw) continue;
    if (!modules.includes(osModule)) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Cannot assign a role for ${moduleAccessLabel(osModule)} without granting access.`,
      );
    }
    if (!isOnboardingRoleForModule(osModule, raw)) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Invalid role for ${moduleAccessLabel(osModule)}.`,
      );
    }
  }
  return roles;
}

function inviteSuccessMessage(
  delivery: AuthIdentityDelivery,
  reused: boolean,
  modules: OsModule[],
  roles: ModuleRoleSelection,
  nextSteps: string[],
): string {
  const accessLine =
    modules.length > 0
      ? `Configured module access: ${modules.map(moduleAccessLabel).join(", ")}.`
      : "No module access was granted yet.";
  const roleParts = modules.map((osModule) => {
    const role = roles[osModule];
    if (role) return `${moduleAccessLabel(osModule)}: ${moduleRoleLabel(role)}`;
    if (osModule === "ADMISSIONS") {
      return `${moduleAccessLabel(osModule)}: Configure in Admissions`;
    }
    return `${moduleAccessLabel(osModule)}: Not selected`;
  });
  const roleLine = roleParts.length ? ` Roles: ${roleParts.join("; ")}.` : "";
  const next =
    nextSteps.length > 0 ? ` Still required: ${nextSteps.join(" ")}` : "";

  if (reused || delivery === "REUSED") {
    return `User linked successfully. ${accessLine}${roleLine}${next}`;
  }
  if (delivery === "INVITE_FALLBACK_NO_EMAIL") {
    return `User created successfully. Invite email could not be delivered — ask the user to use Forgot Password. ${accessLine}${roleLine}${next}`;
  }
  return `User created successfully. Invite sent so they can set their password. ${accessLine}${roleLine}${next}`;
}

async function assignOnboardingRole(input: {
  userId: string;
  actorUserId: string;
  module: OsModule;
  role: OnboardingModuleRole;
  campusId: string;
}) {
  if (input.role !== "MODULE_ADMIN") {
    throw new AppError(
      "VALIDATION_ERROR",
      `Role ${moduleRoleLabel(input.role)} is not supported for ${moduleAccessLabel(input.module)} onboarding.`,
    );
  }
  if (input.userId === input.actorUserId) {
    throw new AppError("VALIDATION_ERROR", "You cannot assign yourself as a module admin.");
  }
  await assignModuleAdmin({
    userId: input.userId,
    module: input.module,
    campusId: input.campusId,
  });
}

/**
 * Platform onboarding for Super Admin:
 * invite/link identity → module access → supported module roles.
 * Never creates or returns passwords.
 * Admissions staff memberships remain module-owned (guidance only).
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
  const moduleRoles = normalizeModuleRoles(modules, input.moduleRoles, input.moduleAdminFor);
  const campusId = input.campusId?.trim() ?? "";
  const needsCampus = Object.values(moduleRoles).includes("MODULE_ADMIN");
  if (needsCampus && !campusId) {
    throw new AppError("VALIDATION_ERROR", "Campus is required for a module admin.");
  }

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

  const grantedModules: OsModule[] = [];
  const failedModules: Array<{ module: OsModule; stage: "access" | "role"; message: string }> = [];

  for (const osModule of modules) {
    try {
      await grantModuleAccessForUser({ userId: identity.id, module: osModule });
      grantedModules.push(osModule);
    } catch (error) {
      failedModules.push({
        module: osModule,
        stage: "access",
        message: error instanceof AppError ? error.safeMessage : "Module access could not be granted.",
      });
    }
  }

  for (const osModule of grantedModules) {
    const role = moduleRoles[osModule];
    if (!role) continue;
    try {
      await assignOnboardingRole({
        userId: identity.id,
        actorUserId: session.user.id,
        module: osModule,
        role,
        campusId,
      });
    } catch (error) {
      failedModules.push({
        module: osModule,
        stage: "role",
        message: error instanceof AppError ? error.safeMessage : "Module Admin could not be assigned.",
      });
    }
  }

  const appliedRoles: ModuleRoleSelection = {};
  for (const osModule of grantedModules) {
    if (moduleRoles[osModule] && !failedModules.some((item) => item.module === osModule && item.stage === "role")) {
      appliedRoles[osModule] = moduleRoles[osModule];
    }
  }

  const nextSteps = buildInviteNextSteps({ modules: grantedModules, roles: appliedRoles });
  const partial = failedModules.length > 0;
  const baseMessage = inviteSuccessMessage(
    identity.delivery,
    identity.reused,
    grantedModules,
    appliedRoles,
    nextSteps,
  );
  const message = partial
    ? `${baseMessage} Partial failure: ${failedModules
        .map((item) => `${moduleAccessLabel(item.module)} (${item.stage}) — ${item.message}`)
        .join("; ")}.`
    : baseMessage;

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "GLOBAL_SUPER_ADMIN" as RoleCode,
    action: "PLATFORM_USER_INVITED",
    entityType: "USER",
    entityId: identity.id,
    after: {
      email,
      modules: grantedModules,
      module_roles: appliedRoles,
      delivery: identity.delivery,
      reused: identity.reused,
      provisioned: identity.provisioned,
      partial,
      failed_modules: failedModules,
    },
    metadata: {
      full_name: fullName,
      phone_provided: Boolean(input.phone),
      next_steps: nextSteps,
    },
  });

  return {
    userId: identity.id,
    email: identity.email,
    delivery: identity.delivery,
    reused: identity.reused,
    provisioned: identity.provisioned,
    modules: grantedModules,
    moduleRoles: appliedRoles,
    nextSteps,
    message,
    partial,
    grantedModules,
    failedModules,
  };
}
