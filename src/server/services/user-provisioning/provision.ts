import "server-only";

import { authInviteRedirectTo } from "@/lib/env/app-url";
import { AppError } from "@/lib/errors/app-error";
import { isServiceRoleConfigured } from "@/lib/env/server";
import type { OsModule } from "@/lib/modules/catalog";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { RoleCode } from "@/types/roles";

export { authInviteRedirectTo };

export { userStatusForFaculty, userStatusForStudent } from "@/lib/people/account-status";

export type ProvisionedAuthUser = {
  id: string;
  email: string;
  reused: boolean;
  provisioned: boolean;
};

/** How Auth identity was obtained — never includes passwords or links. */
export type AuthIdentityDelivery =
  | "INVITE_SENT"
  | "INVITE_FALLBACK_NO_EMAIL"
  | "REUSED";

export type ProvisionedAuthIdentity = ProvisionedAuthUser & {
  delivery: AuthIdentityDelivery;
};

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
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
    await waitForAppUser(existingAuthId, {
      failureCode: "AUTH_USER_SYNC_PENDING",
    });
    const synced = await findAppUserByEmail(input.institutionId, email);
    if (synced && synced.id !== existingAuthId) {
      throw new AppError(
        "CONFLICT",
        "An account already exists for this email in a conflicting identity state.",
      );
    }
    return {
      id: existingAuthId,
      email,
      reused: true,
      provisioned: false,
      delivery: "REUSED",
    };
  }

  const supabase = createServiceRoleClient();
  let data: { user: { id: string } | null } | null = null;
  let error: { message?: string; code?: string; status?: number } | null = null;
  let delivery: AuthIdentityDelivery = "INVITE_SENT";

  const invite = await supabase.auth.admin.inviteUserByEmail(email, {
    data: { full_name: input.fullName },
    redirectTo: authInviteRedirectTo(input.inviteRedirectModule ?? "ACADEMICS"),
  });
  data = invite.data;
  error = invite.error;

  if (error || !data?.user) {
    logger.error("Auth invite failed", { code: error?.code ?? "invite" });
    const already =
      error?.message?.toLowerCase().includes("already") ||
      error?.code === "email_exists" ||
      error?.status === 422;

    if (already) {
      const recoveredId =
        (await findAppUserByEmail(input.institutionId, email))?.id ??
        (await findAuthUserIdByEmail(email));
      if (recoveredId) {
        await waitForAppUser(recoveredId, { failureCode: "AUTH_USER_SYNC_PENDING" });
        return {
          id: recoveredId,
          email,
          reused: true,
          provisioned: false,
          delivery: "REUSED",
        };
      }
      throw new AppError("CONFLICT", "An account already exists for this email.");
    }

    const deliveryBlocked =
      error?.code === "over_email_send_rate_limit" ||
      error?.code === "email_address_invalid" ||
      error?.status === 429 ||
      /rate.?limit|smtp|email.*(not|un)configured|error sending|unable to send/i.test(
        error?.message ?? "",
      );

    if (deliveryBlocked) {
      logger.error("Auth invite delivery blocked; creating confirmed Auth user without password", {
        code: error?.code ?? "invite_delivery",
      });
      const created = await supabase.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { full_name: input.fullName },
      });
      if (created.error || !created.data.user) {
        logger.error("Auth createUser fallback failed", {
          code: created.error?.code ?? "createUser",
        });
        const createAlready =
          created.error?.message?.toLowerCase().includes("already") ||
          created.error?.code === "email_exists" ||
          created.error?.status === 422;
        if (createAlready) {
          const recoveredId =
            (await findAppUserByEmail(input.institutionId, email))?.id ??
            (await findAuthUserIdByEmail(email));
          if (recoveredId) {
            await waitForAppUser(recoveredId, { failureCode: "AUTH_USER_SYNC_PENDING" });
            return {
              id: recoveredId,
              email,
              reused: true,
              provisioned: false,
              delivery: "REUSED",
            };
          }
        }
        throw new AppError("INTERNAL_ERROR", "The account could not be provisioned.");
      }
      data = created.data;
      error = null;
      delivery = "INVITE_FALLBACK_NO_EMAIL";
    } else {
      throw new AppError("INTERNAL_ERROR", "The account could not be provisioned.");
    }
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
