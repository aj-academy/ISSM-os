import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { isSyntheticIdentityEmail, normalizeIdentityEmail } from "@/lib/identity/data-class";
import { logger } from "@/lib/logger/logger";
import {
  admissionsStaffHistorySchema,
  admissionsStaffInviteSchema,
  admissionsStaffPasswordResetSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsSuperAdmin } from "@/server/authz/admissions";
import type { SessionUser } from "@/server/authz/require-user";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { isUserDataClassVisibleToActor, loadActorScopeContext } from "@/server/identity/service-scope";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { filterAuditLogsByDataClass, resolveInstitutionalUserScopeOptions } from "@/server/identity/user-scope";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { assignAdmissionsStaffRole } from "@/server/services/admissions/memberships";
import { grantInheritedCampusAccess, resolveActorCampusId } from "@/server/services/campuses/access";
import {
  authInviteRedirectTo,
  ensureAuthAppUser,
  syncAppUserStatus,
  type AuthIdentityDelivery,
} from "@/server/services/user-provisioning/provision";
import { maybeSendInstitutionStaffWelcomeEmail } from "@/server/services/email/institution-welcome";
import {
  ADMISSIONS_STAFF_ROLE_LABELS,
  type AdmissionsStaffHistoryItem,
} from "@/types/admissions";
import { isGlobalSuperAdminRole, type RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

async function assertCanInheritCampus(userId: string, actorCampusId: string) {
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("user_campus_access")
    .select("campus_id")
    .eq("user_id", userId)
    .eq("status", "ACTIVE");
  if (error) throw new AppError("INTERNAL_ERROR");
  const rows = data ?? [];
  if (rows.length > 1) {
    throw new AppError("FORBIDDEN", "Campus access is ambiguous and cannot be used.");
  }
  const campusId = rows[0]?.campus_id as string | undefined;
  if (campusId && campusId !== actorCampusId) {
    throw new AppError("FORBIDDEN", "You cannot assign a user to another campus.");
  }
}

async function findInstitutionUserId(institutionId: string, email: string) {
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("users")
    .select("id, email")
    .eq("institution_id", institutionId)
    .ilike("email", email)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return data?.id as string | undefined;
}

function inviteSuccessMessage(delivery: AuthIdentityDelivery, reused: boolean, roleCode: string) {
  const roleLabel = ADMISSIONS_STAFF_ROLE_LABELS[roleCode as keyof typeof ADMISSIONS_STAFF_ROLE_LABELS] ?? roleCode;
  if (reused || delivery === "REUSED") {
    return `Admissions access assigned as ${roleLabel}. Existing account was reused — no duplicate identity created.`;
  }
  return `Invite sent. ${roleLabel} membership is active once the user sets their password from the invite email.`;
}

export async function canVerifyAdmissionsStaffIdentity(session: SessionUser) {
  if (!isGlobalSuperAdminRole(session.roles)) return false;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("current_app_user_data_class");
  return !error && data === "REAL";
}

/**
 * Invite or link an Admissions staff identity, then assign membership.
 * Does not assign FACULTY/STUDENT or ACADEMICS. Does not set passwords.
 */
export async function inviteAdmissionsStaff(input: unknown, requestedInstitutionId?: string) {
  requireConfigured();
  const ctx = await requireAdmissionsSuperAdmin();
  const actorCampusId = await resolveActorCampusId();
  const institutionId = resolveInstitutionId(
    ctx.session.user.institution_id,
    requestedInstitutionId,
  );
  const rawInput =
    input && typeof input === "object" && !Array.isArray(input)
      ? Object.fromEntries(
          Object.entries(input as Record<string, unknown>).filter(
            ([key]) => key !== "campusId" && key !== "campus_id" && key !== "campus",
          ),
        )
      : input;
  const parsed = admissionsStaffInviteSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const { fullName, email, phone, roleCode, existingUserId, verifiedIdentity } = parsed.data;
  if (verifiedIdentity) {
    if (!(await canVerifyAdmissionsStaffIdentity(ctx.session))) {
      throw new AppError("FORBIDDEN", "Identity verification requires a verified Global Super Admin.");
    }
    if (isSyntheticIdentityEmail(email)) {
      throw new AppError("VALIDATION_ERROR", "Use the verified staff member's institutional email.");
    }
  }

  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Staff provisioning requires a configured development Supabase project.",
    );
  }

  const knownUserId = existingUserId ?? (await findInstitutionUserId(institutionId, email));
  if (knownUserId) {
    await assertCanInheritCampus(knownUserId, actorCampusId);
  }

  const identity = await ensureAuthAppUser({
    email,
    fullName,
    institutionId,
    existingUserId: existingUserId ?? null,
    inviteRedirectModule: "ADMISSIONS",
  });

  // Cross-institution guard: public.users must belong to actor institution.
  const service = createServiceRoleClient();
  const { data: appUser, error: appUserError } = await service
    .from("users")
    .select("id, institution_id, email")
    .eq("id", identity.id)
    .maybeSingle();
  if (appUserError || !appUser) {
    throw new AppError("INTERNAL_ERROR", "The application user record was not created.");
  }
  if (appUser.institution_id !== institutionId) {
    throw new AppError(
      "FORBIDDEN",
      "This email belongs to a user in another institution and cannot be invited here.",
    );
  }
  if (verifiedIdentity && normalizeIdentityEmail(appUser.email) !== email) {
    throw new AppError("FORBIDDEN", "The verified email does not match this account.");
  }
  const actorScopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  if (!(await isUserDataClassVisibleToActor(actorScopeCtx, appUser.id, service, ctx.session.user.id))) {
    throw new AppError(
      "FORBIDDEN",
      "This email belongs to a protected account outside your data scope and cannot be modified here.",
    );
  }

  const { data: existingMembership, error: membershipError } = await service
    .from("admissions_staff_memberships")
    .select("id, role_code, status")
    .eq("institution_id", institutionId)
    .eq("user_id", identity.id)
    .maybeSingle();
  if (membershipError) throw new AppError("INTERNAL_ERROR");

  if (existingMembership) {
    throw new AppError(
      "CONFLICT",
      `This user already has an Admissions membership (${existingMembership.role_code}, ${existingMembership.status}). Use Change Role or Activate instead of inviting again.`,
    );
  }

  await syncAppUserStatus({
    userId: identity.id,
    institutionId,
    status: "ACTIVE",
    fullName,
    phone: phone ?? null,
  });

  if (!verifiedIdentity) {
    await grantInheritedCampusAccess(identity.id, "ADMISSIONS");
  }
  await assignAdmissionsStaffRole(
    { userId: identity.id, roleCode },
    institutionId,
    verifiedIdentity ? { campusId: actorCampusId, email } : undefined,
  );

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "GLOBAL_SUPER_ADMIN"
      : "MODULE_ADMIN") as RoleCode,
    action: "ADMISSIONS_STAFF_INVITED",
    entityType: "ADMISSIONS_STAFF_MEMBERSHIP",
    entityId: identity.id,
    after: {
      user_id: identity.id,
      email,
      role_code: roleCode,
      delivery: identity.delivery,
      reused: identity.reused,
      provisioned: identity.provisioned,
    },
    metadata: {
      full_name: fullName,
      phone_provided: Boolean(phone),
    },
  });

  if (identity.delivery === "INVITE_SENT") {
    const roleLabel =
      ADMISSIONS_STAFF_ROLE_LABELS[roleCode as keyof typeof ADMISSIONS_STAFF_ROLE_LABELS] ?? roleCode;
    await maybeSendInstitutionStaffWelcomeEmail({
      to: email,
      fullName,
      roleLabel,
      module: "ADMISSIONS",
      activationInviteSent: true,
      idempotencyKey: `staff-welcome:admissions:${identity.id}:${roleCode}`,
    });
  }

  return {
    userId: identity.id,
    email: identity.email,
    roleCode,
    delivery: identity.delivery,
    reused: identity.reused,
    provisioned: identity.provisioned,
    message: inviteSuccessMessage(identity.delivery, identity.reused, roleCode),
  };
}

/**
 * Admin-triggered password reset via Supabase Auth recovery email.
 * Never returns or stores a password.
 */
export async function sendAdmissionsStaffPasswordReset(
  input: unknown,
  requestedInstitutionId?: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsSuperAdmin();
  const institutionId = resolveInstitutionId(
    ctx.session.user.institution_id,
    requestedInstitutionId,
  );
  const parsed = admissionsStaffPasswordResetSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Password reset requires a configured Supabase project.");
  }

  const service = createServiceRoleClient();
  const { data: membership, error } = await service
    .from("admissions_staff_memberships")
    .select("id, user_id, institution_id, users!inner(email, full_name)")
    .eq("id", parsed.data.membershipId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  if (error || !membership) {
    throw new AppError("NOT_FOUND", "The selected membership was not found.");
  }

  const userJoin = membership.users as
    | { email: string; full_name: string }
    | { email: string; full_name: string }[]
    | null;
  const user = Array.isArray(userJoin) ? userJoin[0] : userJoin;
  const email = String(user?.email ?? "")
    .trim()
    .toLowerCase();
  if (!email) {
    throw new AppError("VALIDATION_ERROR", "This membership has no email address.");
  }

  const redirectTo = authInviteRedirectTo("ADMISSIONS");
  const { error: resetError } = await service.auth.resetPasswordForEmail(email, { redirectTo });

  if (resetError) {
    logger.error("Admissions staff password reset email failed", {
      code: resetError.code ?? "resetPasswordForEmail",
    });
    const deliveryBlocked =
      resetError.status === 429 ||
      /rate.?limit|smtp|email.*(not|un)configured|error sending|unable to send/i.test(
        resetError.message ?? "",
      );
    if (deliveryBlocked) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Password reset email could not be delivered. Email provider may be unavailable or rate-limited.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Password reset could not be sent.");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "GLOBAL_SUPER_ADMIN"
      : "MODULE_ADMIN") as RoleCode,
    action: "ADMISSIONS_STAFF_PASSWORD_RESET_SENT",
    entityType: "ADMISSIONS_STAFF_MEMBERSHIP",
    entityId: membership.id,
    after: { user_id: membership.user_id, email },
  });

  return {
    ok: true as const,
    message: "If email delivery is configured, a password reset link was sent to this staff member.",
  };
}

/**
 * Per-membership staff admin history from audit_logs (service-role read after authz).
 * Not a global audit page.
 */
export async function listAdmissionsStaffHistory(
  input: unknown,
  requestedInstitutionId?: string,
): Promise<{ items: AdmissionsStaffHistoryItem[] }> {
  requireConfigured();
  const ctx = await requireAdmissionsSuperAdmin();
  const institutionId = resolveInstitutionId(
    ctx.session.user.institution_id,
    requestedInstitutionId,
  );
  const parsed = admissionsStaffHistorySchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  if (!isServiceRoleConfigured()) {
    return { items: [] };
  }

  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  const { data: membership, error: membershipError } = await service
    .from("admissions_staff_memberships")
    .select("id, user_id, institution_id")
    .eq("id", parsed.data.membershipId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  if (
    membershipError ||
    !membership ||
    !(await isUserDataClassVisibleToActor(
      scopeCtx,
      String(membership.user_id),
      service,
      ctx.session.user.id,
    ))
  ) {
    throw new AppError("NOT_FOUND", "The selected membership was not found.");
  }

  const { data: rows, error } = await service
    .from("audit_logs")
    .select("id, action, created_at, actor_user_id, entity_type, before_json, after_json, metadata, entity_id")
    .eq("institution_id", institutionId)
    .eq("entity_type", "ADMISSIONS_STAFF_MEMBERSHIP")
    .or(`entity_id.eq.${membership.id},entity_id.eq.${membership.user_id}`)
    .order("created_at", { ascending: false })
    .limit(40);

  if (error) {
    logger.error("Admissions staff history load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Staff history could not be loaded.");
  }

  const authClient = await createAuthenticatedServerClient();
  const userScopeOpts = await resolveInstitutionalUserScopeOptions(
    authClient,
    institutionId,
    ctx.session.user.id,
  );
  const visibleRows = await filterAuditLogsByDataClass(
    authClient,
    (rows ?? []) as Array<{
      id: string;
      action: string;
      created_at: string;
      actor_user_id: string | null;
      entity_type?: string | null;
      before_json?: unknown;
      after_json?: unknown;
      metadata?: unknown;
      entity_id?: string | null;
    }>,
    ctx.session.user.id,
    userScopeOpts,
  );

  const actorIds = [
    ...new Set(
      visibleRows
        .map((row) => row.actor_user_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const actorNames = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data: actors } = await service
      .from("users")
      .select("id, full_name")
      .in("id", actorIds);
    for (const actor of actors ?? []) {
      actorNames.set(String(actor.id), String(actor.full_name ?? "Admin"));
    }
  }

  return {
    items: visibleRows.map((row) => ({
      id: String(row.id),
      action: String(row.action),
      created_at: String(row.created_at),
      actor_user_id: row.actor_user_id ? String(row.actor_user_id) : null,
      actor_name: row.actor_user_id ? (actorNames.get(String(row.actor_user_id)) ?? "Admin") : null,
      before_json: (row.before_json as Record<string, unknown> | null) ?? null,
      after_json: (row.after_json as Record<string, unknown> | null) ?? null,
      metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    })),
  };
}
