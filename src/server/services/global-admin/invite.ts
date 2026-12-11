import "server-only";

import { writeAuditLog } from "@/server/audit/write-audit";
import { AppError } from "@/lib/errors/app-error";
import { isServiceRoleConfigured } from "@/lib/env/server";
import {
  dataClassColumnMissing,
  isSyntheticIdentityEmail,
  planInvitedUserDataClassAlignment,
  resolveStoredDataClass,
  type DataClass,
  type InvitedUserClassificationPlan,
} from "@/lib/identity/data-class";
import { logger } from "@/lib/logger/logger";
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
  syncUserCampusMemberships,
} from "@/server/services/global-admin/platform-access";
import { moduleSupportsDualCampusInvite } from "@/lib/super-admin/invite-module-admin-form";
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
  /** Optional multi-campus selection (UI: All Campuses / value BOTH) for eligible dual-campus modules. */
  campusIds?: string[] | null;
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
  return `User created successfully. Invite sent so they can set their password. ${accessLine}${roleLine}${next}`;
}

export type PlatformInviteClassificationPlan = InvitedUserClassificationPlan;

/**
 * Enforces REAL / TEST / UNKNOWN isolation when Global Super Admin provisions
 * a platform user by delegating to the shared classification planner.
 */
export function planPlatformInviteDataClassAlignment(input: {
  actorDataClass: DataClass;
  targetDataClass: DataClass;
  targetEmail: string;
}): PlatformInviteClassificationPlan {
  return planInvitedUserDataClassAlignment({
    actorDataClass: input.actorDataClass,
    targetDataClass: input.targetDataClass,
    targetEmail: input.targetEmail,
    realReason: "Global Super Admin provisioned institutional platform user.",
    testReason: "TEST Global Super Admin provisioned test platform user.",
  });
}

function missingClassifyDataClassRpc(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const message = error.message?.toLowerCase() ?? "";
  return message.includes("classify_user_data_class") && message.includes("does not exist");
}

async function loadActorDataClass(actorUserId: string): Promise<{
  columnPresent: boolean;
  dataClass: DataClass;
}> {
  const service = createServiceRoleClient();
  const { data: actorRow, error: actorError } = await service
    .from("users")
    .select("data_class")
    .eq("id", actorUserId)
    .maybeSingle();
  if (actorError) {
    if (dataClassColumnMissing(actorError)) {
      return { columnPresent: false, dataClass: "UNKNOWN" };
    }
    logger.error("Actor data_class lookup failed during platform invite", {
      code: actorError.code,
    });
    throw new AppError(
      "INTERNAL_ERROR",
      "Unable to verify administrator data scope for user provisioning.",
    );
  }
  return {
    columnPresent: true,
    dataClass: resolveStoredDataClass(
      (actorRow as { data_class?: string | null } | null)?.data_class,
    ),
  };
}

async function alignInvitedUserDataClass(input: {
  actorDataClass: DataClass;
  targetUserId: string;
  targetEmail: string;
  targetDataClass: DataClass;
}) {
  const service = createServiceRoleClient();
  const plan = planPlatformInviteDataClassAlignment({
    actorDataClass: input.actorDataClass,
    targetDataClass: input.targetDataClass,
    targetEmail: input.targetEmail,
  });

  if (plan.kind === "reject") {
    throw new AppError(plan.code, plan.message);
  }
  if (plan.kind === "noop") {
    return;
  }

  const { error: classifyError } = await service.rpc("classify_user_data_class", {
    p_user_id: input.targetUserId,
    p_data_class: plan.dataClass,
    p_evidence: plan.evidence,
    p_reason: plan.reason,
  });
  if (classifyError) {
    if (missingClassifyDataClassRpc(classifyError)) return;
    logger.error("Platform invite user data_class classification failed", {
      code: classifyError.code,
    });
    if (classifyError.message?.includes("SYNTHETIC_EMAIL_CANNOT_BE_REAL")) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Synthetic test email addresses cannot be provisioned as real institutional users.",
      );
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "The user account was created, but institutional scope classification could not be completed. Retry to complete setup.",
    );
  }
}

async function assignOnboardingRole(input: {
  userId: string;
  actorUserId: string;
  module: OsModule;
  role: OnboardingModuleRole;
  campusIds: string[];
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
  const primaryCampusId = input.campusIds[0] ?? "";
  await assignModuleAdmin({
    userId: input.userId,
    module: input.module,
    campusId: primaryCampusId,
  });
  if (input.campusIds.length > 1) {
    await syncUserCampusMemberships({
      userId: input.userId,
      campusIds: input.campusIds,
      mode: "replace",
      module: input.module,
    });
  }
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
  const rawCampusIds = Array.isArray(input.campusIds)
    ? input.campusIds.map((id) => String(id ?? "").trim()).filter(Boolean)
    : [];
  const primaryCampusId = input.campusId?.trim() ?? "";
  const requestedCampusIds = [
    ...new Set(rawCampusIds.length > 0 ? rawCampusIds : primaryCampusId ? [primaryCampusId] : []),
  ];
  const needsCampus = Object.values(moduleRoles).includes("MODULE_ADMIN");
  if (needsCampus && requestedCampusIds.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Campus is required for a module admin.");
  }
  if (requestedCampusIds.length > 1) {
    const dualEligible =
      modules.length === 1 && moduleSupportsDualCampusInvite(modules[0]);
    if (!dualEligible) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Multi-campus invites are only supported for Academics or Placements module admins.",
      );
    }
  }

  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "User provisioning requires a configured development Supabase project.",
    );
  }

  if (requestedCampusIds.length > 1) {
    const preflightService = createServiceRoleClient();
    const { data: activeCampuses, error: campusCheckError } = await preflightService
      .from("campuses")
      .select("id")
      .eq("institution_id", session.user.institution_id)
      .eq("status", "ACTIVE")
      .in("id", requestedCampusIds);
    if (campusCheckError || (activeCampuses ?? []).length !== requestedCampusIds.length) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Every selected campus must be an active campus in your institution.",
      );
    }
  }

  const actorScope = await loadActorDataClass(session.user.id);
  if (actorScope.columnPresent && actorScope.dataClass === "REAL" && isSyntheticIdentityEmail(email)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Synthetic test email addresses cannot be provisioned as real institutional users.",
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
  let appUser: { id: string; institution_id: string; status: string; data_class?: string | null } | null = null;
  let dataClassPresent = actorScope.columnPresent;
  const appUserWithClass = dataClassPresent
    ? await service
        .from("users")
        .select("id, institution_id, status, data_class")
        .eq("id", identity.id)
        .maybeSingle()
    : await service
        .from("users")
        .select("id, institution_id, status")
        .eq("id", identity.id)
        .maybeSingle();
  if (appUserWithClass.error && dataClassColumnMissing(appUserWithClass.error)) {
    dataClassPresent = false;
    const fallback = await service
      .from("users")
      .select("id, institution_id, status")
      .eq("id", identity.id)
      .maybeSingle();
    if (fallback.error || !fallback.data) {
      throw new AppError("INTERNAL_ERROR", "The application user record was not created.");
    }
    appUser = fallback.data;
  } else if (appUserWithClass.error || !appUserWithClass.data) {
    throw new AppError("INTERNAL_ERROR", "The application user record was not created.");
  } else {
    appUser = appUserWithClass.data;
  }
  if (appUser.institution_id !== session.user.institution_id) {
    throw new AppError(
      "FORBIDDEN",
      "This email belongs to a user in another institution and cannot be invited here.",
    );
  }

  if (dataClassPresent) {
    await alignInvitedUserDataClass({
      actorDataClass: actorScope.dataClass,
      targetUserId: identity.id,
      targetEmail: email,
      targetDataClass: resolveStoredDataClass(appUser.data_class),
    });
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
        campusIds: requestedCampusIds,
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
      campus_ids: requestedCampusIds,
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
