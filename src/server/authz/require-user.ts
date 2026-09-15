import "server-only";

import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assertActiveStatus, assertHasRole } from "@/server/authz/policies";
import type { AppUser } from "@/types/database";
import type { RoleCode } from "@/types/roles";
import { isRoleCode } from "@/types/roles";

export type SessionUser = {
  user: AppUser;
  roles: RoleCode[];
};

type UserRoleRow = {
  status: string;
  roles: { code: string } | { code: string }[] | null;
};

function extractRoleCodes(rows: UserRoleRow[] | null): RoleCode[] {
  if (!rows) {
    return [];
  }

  const codes: RoleCode[] = [];
  for (const row of rows) {
    if (row.status !== "ACTIVE") {
      continue;
    }
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (role && isRoleCode(role.code)) {
      codes.push(role.code);
    }
  }
  return codes;
}

export async function requireAuthenticatedUser(): Promise<SessionUser> {
  const supabase = await createAuthenticatedServerClient();
  const {
    data: { user: authUser },
    error,
  } = await supabase.auth.getUser();

  if (error || !authUser) {
    throw new AppError("UNAUTHENTICATED");
  }

  const { data: appUser, error: userError } = await supabase
    .from("users")
    .select(
      "id, institution_id, email, full_name, phone, status, disabled_at, last_login_at, created_at, updated_at",
    )
    .eq("id", authUser.id)
    .maybeSingle();

  if (userError) {
    logger.error("Failed to load application user", {
      userId: authUser.id,
      code: userError.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  if (!appUser) {
    const { data: institutionId } = await supabase.rpc("current_app_user_institution_id");
    if (institutionId) {
      throw new AppError(
        "FORBIDDEN",
        "This account is disabled. Contact the administrator.",
      );
    }
    throw new AppError("UNAUTHENTICATED");
  }

  const { data: roleRows, error: roleError } = await supabase
    .from("user_roles")
    .select("status, roles!inner(code)")
    .eq("user_id", authUser.id);

  if (roleError) {
    logger.error("Failed to load user roles", {
      userId: authUser.id,
      code: roleError.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  return {
    user: appUser as AppUser,
    roles: extractRoleCodes((roleRows as UserRoleRow[] | null) ?? []),
  };
}

export async function requireActiveUser(): Promise<SessionUser> {
  const session = await requireAuthenticatedUser();
  assertActiveStatus(session.user.status);
  return session;
}

export async function requireRole(required: RoleCode[]): Promise<SessionUser> {
  const session = await requireActiveUser();
  assertHasRole(session.roles, required);
  return session;
}

export async function requireSuperAdmin(): Promise<SessionUser> {
  return requireRole(["SUPER_ADMIN"]);
}
