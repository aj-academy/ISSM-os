import "server-only";

import {
  AUTH_INVITE_ORPHAN_RECOVERY,
  classifyAuthInviteFailure,
} from "@/lib/auth/invite-delivery";
import { authInviteRedirectTo } from "@/lib/env/app-url";
import { AppError } from "@/lib/errors/app-error";
import { isServiceRoleConfigured } from "@/lib/env/server";
import type { OsModule } from "@/lib/modules/catalog";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { RoleCode } from "@/types/roles";

export { authInviteRedirectTo };
export {
  AUTH_INVITE_ORPHAN_RECOVERY,
  classifyAuthInviteFailure,
} from "@/lib/auth/invite-delivery";

export { userStatusForFaculty, userStatusForStudent } from "@/lib/people/account-status";

export type ProvisionedAuthUser = {
  id: string;
  email: string;
  reused: boolean;
  provisioned: boolean;
};

/**
 * How Auth identity was obtained — never includes passwords or links.
 * Fail-closed: invite email delivery failures do not create confirmed users.
 * Historical audits may still record INVITE_FALLBACK_NO_EMAIL from older builds.
 */
export type AuthIdentityDelivery = "INVITE_SENT" | "REUSED";

/** @deprecated Never returned after fail-closed invite hardening. Kept for audit history reads. */
export type LegacyAuthIdentityDelivery = AuthIdentityDelivery | "INVITE_FALLBACK_NO_EMAIL";

export type ProvisionedAuthIdentity = ProvisionedAuthUser & {
  delivery: AuthIdentityDelivery;
};

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

type AuthInviteAdminError = {
  message?: string;
  code?: string;
  status?: number;
} | null;

async function sendAuthInviteEmail(input: {
  email: string;
  fullName: string;
  inviteRedirectModule?: OsModule;
  /** Absolute redirect override (e.g. Vendor Portal invite). */
  inviteRedirectTo?: string;
}): Promise<{
  data: { user: { id: string } | null } | null;
  error: AuthInviteAdminError;
}> {
  const supabase = createServiceRoleClient();
  const invite = await supabase.auth.admin.inviteUserByEmail(input.email, {
    data: { full_name: input.fullName },
    redirectTo:
      input.inviteRedirectTo?.trim() ||
      authInviteRedirectTo(input.inviteRedirectModule ?? "ACADEMICS"),
  });
  return {
    data: invite.data,
    error: invite.error
      ? {
          message: invite.error.message,
          code: invite.error.code,
          status: invite.error.status,
        }
      : null,
  };
}

/**
 * never_activated: Auth identity exists but has never signed in (invite orphan risk).
 * activated: signed in at least once — safe to REUSE without re-invite.
 * unknown: cannot determine — must not REUSE; require resend or fail closed.
 */
async function getAuthActivationState(
  userId: string,
): Promise<"never_activated" | "activated" | "unknown"> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error || !data?.user) {
    logger.error("Auth getUserById failed during invite reuse check", {
      code: error?.code ?? "getUserById",
    });
    return "unknown";
  }
  const lastSignIn = data.user.last_sign_in_at;
  if (lastSignIn) return "activated";
  return "never_activated";
}

/**
 * Only verified activated Auth users may be REUSED without another invite.
 * never_activated / unknown must attempt the established resend-safe invite flow
 * (or fail closed on delivery/provider errors) so callers never grant membership
 * solely because the email already exists in Auth.
 */
async function reuseActivatedOrResendInvite(input: {
  authUserId: string;
  email: string;
  fullName: string;
  inviteRedirectModule?: OsModule;
  inviteRedirectTo?: string;
  phase: string;
}): Promise<ProvisionedAuthIdentity> {
  await waitForAppUser(input.authUserId, {
    failureCode: "AUTH_USER_SYNC_PENDING",
  });

  const activation = await getAuthActivationState(input.authUserId);
  if (activation === "activated") {
    return {
      id: input.authUserId,
      email: input.email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  const resend = await sendAuthInviteEmail({
    email: input.email,
    fullName: input.fullName,
    inviteRedirectModule: input.inviteRedirectModule,
    inviteRedirectTo: input.inviteRedirectTo,
  });
  if (resend.error) {
    throwInviteDeliveryOrProvisionFailure(resend.error, {
      orphanAuthUserId: input.authUserId,
      phase: input.phase,
    });
  }

  return {
    id: input.authUserId,
    email: input.email,
    reused: true,
    provisioned: false,
    delivery: "INVITE_SENT",
  };
}

function throwInviteDeliveryOrProvisionFailure(
  error: AuthInviteAdminError,
  context: {
    orphanAuthUserId?: string | null;
    phase: string;
    failureClass?: ReturnType<typeof classifyAuthInviteFailure>;
  },
): never {
  const failureClass = context.failureClass ?? classifyAuthInviteFailure(error);
  const orphanId = context.orphanAuthUserId ?? null;

  if (failureClass === "delivery_blocked") {
    logger.error("Auth invite delivery blocked; refusing silent createUser fallback", {
      code: error?.code ?? "invite_delivery",
      phase: context.phase,
      orphan: Boolean(orphanId),
    });
    throw new AppError(
      "INTERNAL_ERROR",
      orphanId
        ? "Invitation email could not be delivered. No Admissions or platform access was granted. An Auth identity may already exist for this email — fix Supabase Auth SMTP, then retry the invite (resend). The application will not delete Auth users automatically."
        : "Invitation email could not be delivered. No account or access was created. Verify Supabase Auth SMTP (not application EMAIL_PROVIDER), then retry the invite.",
      {
        fieldErrors: {
          failureCode: "INVITE_EMAIL_DELIVERY_FAILED",
          recovery: "RETRY_INVITE_AFTER_AUTH_SMTP",
          orphanAuthMayExist: orphanId ? "true" : "false",
          // Never put raw provider messages or secrets in fieldErrors.
          recoveryGuide: AUTH_INVITE_ORPHAN_RECOVERY,
        },
      },
    );
  }

  logger.error("Auth invite provision failed", {
    code: error?.code ?? "invite",
    phase: context.phase,
  });
  throw new AppError("INTERNAL_ERROR", "The account could not be provisioned.", {
    fieldErrors: {
      failureCode: "INVITE_PROVISION_FAILED",
      orphanAuthMayExist: orphanId ? "true" : "false",
    },
  });
}

/**
 * Ensures Auth + public.users exist for an email without assigning platform roles
 * or module access. Used by Admissions staff invite (membership grants ADMISSIONS).
 * Never creates passwords.
 */
export async function ensureAuthAppUser(input: {
  email: string;
  fullName: string;
  institutionId: string;
  /** Skip invite and reconcile this known Auth/app user id (orphan recovery). */
  existingUserId?: string | null;
  /**
   * Module context for invite email password-setup redirect.
   * Defaults to ACADEMICS for academic People provisioning.
   */
  inviteRedirectModule?: OsModule;
  /** Absolute redirect override (Vendor Portal invites). */
  inviteRedirectTo?: string;
}): Promise<ProvisionedAuthIdentity> {
  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "User provisioning requires a configured development Supabase project.",
    );
  }

  const email = normalizeEmail(input.email);
  if (!email) {
    throw new AppError("VALIDATION_ERROR", "Email is required to provision an account.");
  }

  if (input.existingUserId) {
    await waitForAppUser(input.existingUserId, {
      failureCode: "AUTH_USER_SYNC_PENDING",
    });
    return {
      id: input.existingUserId,
      email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  const existingApp = await findAppUserByEmail(input.institutionId, email);
  if (existingApp) {
    return {
      id: existingApp.id,
      email: existingApp.email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  const existingAuthId = await findAuthUserIdByEmail(email);
  if (existingAuthId) {
    const synced = await findAppUserByEmail(input.institutionId, email);
    if (synced && synced.id !== existingAuthId) {
      throw new AppError(
        "CONFLICT",
        "An account already exists for this email in a conflicting identity state.",
      );
    }

    // Orphan / never-activated / unknown Auth users must not silently become REUSED.
    return reuseActivatedOrResendInvite({
      authUserId: existingAuthId,
      email,
      fullName: input.fullName,
      inviteRedirectModule: input.inviteRedirectModule,
      inviteRedirectTo: input.inviteRedirectTo,
      phase: "resend_never_activated",
    });
  }

  const invite = await sendAuthInviteEmail({
    email,
    fullName: input.fullName,
    inviteRedirectModule: input.inviteRedirectModule,
    inviteRedirectTo: input.inviteRedirectTo,
  });
  const data = invite.data;
  const error = invite.error;
  const delivery: AuthIdentityDelivery = "INVITE_SENT";

  if (error || !data?.user) {
    logger.error("Auth invite failed", { code: error?.code ?? "invite" });
    const failureClass = classifyAuthInviteFailure(error);
    const partialUserId = data?.user?.id ?? (await findAuthUserIdByEmail(email));

    if (failureClass === "already_exists") {
      // Lookup miss then already_exists: never REUSE solely because the email exists.
      // Require verified activation; otherwise resend-safe invite or fail closed.
      const recoveredId =
        (await findAppUserByEmail(input.institutionId, email))?.id ??
        partialUserId ??
        (await findAuthUserIdByEmail(email));
      if (!recoveredId) {
        throw new AppError("CONFLICT", "An account already exists for this email.");
      }
      const synced = await findAppUserByEmail(input.institutionId, email);
      if (synced && synced.id !== recoveredId) {
        throw new AppError(
          "CONFLICT",
          "An account already exists for this email in a conflicting identity state.",
        );
      }
      return reuseActivatedOrResendInvite({
        authUserId: recoveredId,
        email,
        fullName: input.fullName,
        inviteRedirectModule: input.inviteRedirectModule,
        inviteRedirectTo: input.inviteRedirectTo,
        phase: "already_exists_activation_gate",
      });
    }

    // Fail-closed: never createUser(email_confirm) and never return an identity to
    // callers that would assign membership after a delivery/transport failure.
    throwInviteDeliveryOrProvisionFailure(error, {
      orphanAuthUserId: partialUserId,
      phase: "initial_invite",
      failureClass,
    });
  }

  const userId = data.user!.id;
  try {
    await waitForAppUser(userId, { failureCode: "AUTH_USER_SYNC_PENDING" });
  } catch (waitError) {
    if (waitError instanceof AppError) {
      throw new AppError(waitError.code, waitError.safeMessage, {
        fieldErrors: {
          ...(waitError.fieldErrors ?? {}),
          resolvedUserId: userId,
          authProvisioned: "true",
        },
        cause: waitError,
      });
    }
    throw waitError;
  }

  return { id: userId, email, reused: false, provisioned: true, delivery };
}

/**
 * Idempotent Auth provisioning for Students / Faculty.
 * Never creates default passwords. Never invites twice when an account already exists.
 * Reuses public.users when present; reconciles auth.users → public.users when needed.
 */
export async function provisionAuthUser(input: {
  email: string;
  fullName: string;
  institutionId: string;
  role: RoleCode;
  actorUserId: string;
  /** Skip invite and reconcile this known Auth/app user id (orphan recovery). */
  existingUserId?: string | null;
}): Promise<ProvisionedAuthUser> {
  const identity = await ensureAuthAppUser({
    email: input.email,
    fullName: input.fullName,
    institutionId: input.institutionId,
    existingUserId: input.existingUserId,
  });
  await assignRole(identity.id, input.role, input.actorUserId);
  await grantAcademicsModule(identity.id, input.institutionId, input.actorUserId);
  return {
    id: identity.id,
    email: identity.email,
    reused: identity.reused,
    provisioned: identity.provisioned,
  };
}

async function waitForAppUser(
  userId: string,
  options?: { failureCode?: string; attempts?: number; delayMs?: number },
) {
  const supabase = createServiceRoleClient();
  const attempts = options?.attempts ?? 8;
  const delayMs = options?.delayMs ?? 200;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const { data } = await supabase.from("users").select("id").eq("id", userId).maybeSingle();
    if (data) return;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw new AppError(
    "INTERNAL_ERROR",
    options?.failureCode === "AUTH_USER_SYNC_PENDING"
      ? "AUTH_USER_SYNC_PENDING: Auth user exists but the application user record is not ready yet. Retry shortly."
      : "The application user record was not created.",
    options?.failureCode
      ? { fieldErrors: { failureCode: options.failureCode, resolvedUserId: userId } }
      : undefined,
  );
}

async function findAppUserByEmail(institutionId: string, email: string) {
  const supabase = createServiceRoleClient();
  const normalized = normalizeEmail(email);
  const { data } = await supabase
    .from("users")
    .select("id, email, institution_id")
    .eq("institution_id", institutionId)
    .ilike("email", normalized);
  const match = (data ?? []).find(
    (row) => normalizeEmail(String(row.email ?? "")) === normalized,
  );
  return match
    ? { id: String(match.id), email: String(match.email), institutionId: String(match.institution_id) }
    : null;
}

/** Bounded Auth admin scan for orphan recovery. Prefer public.users when present. */
async function findAuthUserIdByEmail(email: string): Promise<string | null> {
  const supabase = createServiceRoleClient();
  const normalized = normalizeEmail(email);
  const maxPages = 5;
  const perPage = 200;
  for (let page = 1; page <= maxPages; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) {
      logger.error("Auth user lookup failed", { code: error.code ?? "listUsers" });
      return null;
    }
    const users = data?.users ?? [];
    const match = users.find((user) => normalizeEmail(user.email ?? "") === normalized);
    if (match?.id) return match.id;
    if (users.length < perPage) break;
  }
  return null;
}

export async function assignRole(userId: string, role: RoleCode, actorUserId: string) {
  const supabase = createServiceRoleClient();
  const { data: roleRow, error: roleError } = await supabase
    .from("roles")
    .select("id")
    .eq("code", role)
    .maybeSingle();
  if (roleError || !roleRow) {
    throw new AppError("INTERNAL_ERROR", "Required role is missing.");
  }

  const { error } = await supabase.from("user_roles").upsert(
    {
      user_id: userId,
      role_id: roleRow.id,
      status: "ACTIVE",
      assigned_by: actorUserId,
    },
    { onConflict: "user_id,role_id" },
  );
  if (error) {
    logger.error("Role assignment failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}

async function grantAcademicsModule(userId: string, institutionId: string, actorUserId: string) {
  const supabase = createServiceRoleClient();
  const { error } = await supabase.from("user_module_access").upsert(
    {
      institution_id: institutionId,
      user_id: userId,
      module: "ACADEMICS",
      status: "ACTIVE",
      granted_by: actorUserId,
    },
    { onConflict: "user_id,module" },
  );
  if (error) {
    logger.error("Academic module grant failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}

export async function syncAppUserStatus(input: {
  userId: string;
  institutionId: string;
  status: "ACTIVE" | "INACTIVE";
  fullName?: string;
  phone?: string | null;
}) {
  const supabase = createServiceRoleClient();
  const { error } = await supabase
    .from("users")
    .update({
      status: input.status,
      disabled_at: input.status === "ACTIVE" ? null : new Date().toISOString(),
      ...(input.fullName ? { full_name: input.fullName } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
    })
    .eq("id", input.userId)
    .eq("institution_id", input.institutionId);
  if (error) {
    logger.error("User status sync failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}
