import "server-only";

import { cache } from "react";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  classifySessionProbeError,
  isTransientSessionFailure,
} from "@/lib/auth/session-validation";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { type OsModule, isOsModule } from "@/lib/modules/catalog";
import { assertActiveStatus, assertHasRole } from "@/server/authz/policies";
import type { AppUser } from "@/types/database";
import {
  type ModuleRoleAssignment,
  type RoleCode,
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
  isModuleAdminRole,
  isRoleCode,
} from "@/types/roles";

export type SessionUser = {
  user: AppUser;
  roles: RoleCode[];
  moduleRoles: ModuleRoleAssignment[];
};

type UserRoleRow = {
  status: string;
  roles: { code: string } | { code: string }[] | null;
};

type UserModuleRoleRow = {
  status: string;
  modules: { code: string; status: string } | { code: string; status: string }[] | null;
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

function extractModuleRoles(rows: UserModuleRoleRow[] | null): ModuleRoleAssignment[] {
  if (!rows) {
    return [];
  }

  const assignments: ModuleRoleAssignment[] = [];
  for (const row of rows) {
    if (row.status !== "ACTIVE") {
      continue;
    }
    const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (!moduleRow || moduleRow.status !== "ACTIVE" || !role) {
      continue;
    }
    assignments.push({ module: moduleRow.code, role: role.code });
  }
  return assignments;
}

function mergeSessionRoles(
  globalRoles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[],
): RoleCode[] {
  const codes = [...globalRoles];
  for (const row of moduleRoles) {
    if (isRoleCode(row.role) && !codes.includes(row.role)) {
      codes.push(row.role);
    }
  }
  return codes;
}

/**
 * Canonical authenticated actor for the current server request.
 * Deduped via React `cache()` — one getUser + users/roles load per request.
 * Not persisted across requests; never shared between users.
 */
export const requireAuthenticatedUser = cache(async (): Promise<SessionUser> => {
  const supabase = await createAuthenticatedServerClient();
  const {
    data: { user: authUser },
    error,
  } = await supabase.auth.getUser().catch((error: unknown) => ({ data: { user: null }, error }));

  if (error) {
    const status = classifySessionProbeError(error);
    // Temporary Auth/network failures must not become login redirects.
    if (isTransientSessionFailure(status)) {
      logger.warn("Auth getUser probe failed transiently", {
        status,
        code: typeof error === "object" && error && "code" in error ? String(error.code) : undefined,
      });
      throw new AppError(
        "INTERNAL_ERROR",
        "Authentication service temporarily unavailable. Please retry.",
        { cause: error },
      );
    }
    throw new AppError("UNAUTHENTICATED", undefined, { cause: error });
  }

  if (!authUser) {
    throw new AppError("UNAUTHENTICATED");
  }

  const { isActiveSessionRecoveryOnly } = await import(
    "@/server/auth/recovery-state-cookies"
  );
  if (await isActiveSessionRecoveryOnly(supabase, authUser.id)) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Complete your password reset and sign in to continue.",
    );
  }

  const isExpiredJwtError = (err: { code?: string | null; message?: string | null } | null | undefined) =>
    Boolean(err && (err.code === "PGRST303" || /jwt expired/i.test(err.message ?? "")));

  const loadIdentityRecords = async () => {
    const { withBoundedRetry } = await import("@/lib/network/bounded-retry");
    return Promise.all([
      supabase.from("user_roles").select("status, roles!inner(code)").eq("user_id", authUser.id),
      supabase
        .from("user_module_roles")
        .select("status, modules!inner(code, status), roles!inner(code)")
        .eq("user_id", authUser.id),
      withBoundedRetry(
        async () => {
          const { data, error: userError } = await supabase
            .from("users")
            .select(
              "id, institution_id, email, full_name, phone, status, disabled_at, last_login_at, created_at, updated_at",
            )
            .eq("id", authUser.id)
            .maybeSingle();
          if (userError) {
            const code = userError.code ?? "";
            const message = userError.message ?? "";
            if (isExpiredJwtError(userError)) {
              throw new AppError("UNAUTHENTICATED", undefined, { cause: userError });
            }
            if (
              code === "57014" ||
              /timeout|fetch failed|ECONNRESET|503|502|429/i.test(`${code} ${message}`)
            ) {
              throw Object.assign(new Error(message || code || "user_load_transient"), { code });
            }
            logger.error("Failed to load application user", {
              userId: authUser.id,
              code,
            });
            throw new AppError("INTERNAL_ERROR", undefined, { cause: userError });
          }
          return data as Record<string, unknown> | null;
        },
        { attempts: 3, baseDelayMs: 200 },
      ).catch((error: unknown) => {
        if (error instanceof AppError) throw error;
        const code = error && typeof error === "object" && "code" in error ? error.code : "UNKNOWN";
        logger.error("Failed to load application user", { code });
        throw new AppError("INTERNAL_ERROR", undefined, { cause: error });
      }),
    ]);
  };

  let [{ data: roleRows, error: roleError }, { data: moduleRoleRows, error: moduleRoleError }, appUser] =
    await loadIdentityRecords().catch(async (error: unknown) => {
      if (!isAppError(error) || error.code !== "UNAUTHENTICATED") throw error;
      // PGRST303 ("JWT expired") on DB lookup after getUser(): refresh session once.
      const { data: refreshed, error: refreshError } = await supabase.auth
        .refreshSession()
        .catch((err: unknown) => ({ data: { session: null }, error: err }));
      if (refreshError) {
        const status = classifySessionProbeError(refreshError);
        if (isTransientSessionFailure(status)) {
          throw new AppError("INTERNAL_ERROR", "Authentication service temporarily unavailable. Please retry.", {
            cause: refreshError,
          });
        }
        throw new AppError("UNAUTHENTICATED", undefined, { cause: refreshError });
      }
      if (!refreshed?.session) {
        throw error;
      }
      return loadIdentityRecords();
    });

  if (isExpiredJwtError(roleError) || isExpiredJwtError(moduleRoleError)) {
    const { data: refreshed, error: refreshError } = await supabase.auth
      .refreshSession()
      .catch((err: unknown) => ({ data: { session: null }, error: err }));
    if (refreshError) {
      const status = classifySessionProbeError(refreshError);
      if (isTransientSessionFailure(status)) {
        throw new AppError("INTERNAL_ERROR", "Authentication service temporarily unavailable. Please retry.", {
          cause: refreshError,
        });
      }
      throw new AppError("UNAUTHENTICATED", undefined, { cause: refreshError });
    }
    if (!refreshed?.session) {
      throw new AppError("UNAUTHENTICATED", undefined, { cause: roleError ?? moduleRoleError });
    }
    [{ data: roleRows, error: roleError }, { data: moduleRoleRows, error: moduleRoleError }, appUser] =
      await loadIdentityRecords();
  }

  if (!appUser) {
    const { data: institutionId, error: institutionError } = await supabase.rpc("current_app_user_institution_id");
    if (institutionError) {
      logger.error("Failed to verify application account status", { code: institutionError.code });
      throw new AppError("INTERNAL_ERROR", undefined, { cause: institutionError });
    }
    if (institutionId) {
      throw new AppError(
        "FORBIDDEN",
        "This account is disabled. Contact the administrator.",
      );
    }
    throw new AppError("UNAUTHENTICATED");
  }

  if (roleError) {
    if (isExpiredJwtError(roleError)) {
      throw new AppError("UNAUTHENTICATED", undefined, { cause: roleError });
    }
    logger.error("Failed to load user roles", {
      userId: authUser.id,
      code: roleError.code,
    });
    throw new AppError("INTERNAL_ERROR", undefined, { cause: roleError });
  }

  if (moduleRoleError) {
    if (isExpiredJwtError(moduleRoleError)) {
      throw new AppError("UNAUTHENTICATED", undefined, { cause: moduleRoleError });
    }
    logger.warn("Failed to load user module roles", {
      code: moduleRoleError.code,
    });
    // Older deployments can legitimately lack this table. Other errors make
    // the user's grant set indeterminate and must be surfaced as a load failure.
    if (moduleRoleError.code !== "42P01" && moduleRoleError.code !== "PGRST205") {
      throw new AppError("INTERNAL_ERROR", undefined, { cause: moduleRoleError });
    }
  }

  const moduleRoles = extractModuleRoles(
    (moduleRoleRows as UserModuleRoleRow[] | null) ?? [],
  );
  const globalRoles = extractRoleCodes((roleRows as UserRoleRow[] | null) ?? []);
  const roles = mergeSessionRoles(globalRoles, moduleRoles);

  const { isSessionPolicyEnabled } = await import("@/lib/auth/session-policy");
  if (isSessionPolicyEnabled()) {
    const {
      clearSessionPolicyCookies,
      resolveAuthSessionIdentity,
    } = await import("@/server/auth/session-policy-cookies");
    const { enforceSessionPolicy } = await import("@/server/auth/enforce-session-policy");
    const identity = await resolveAuthSessionIdentity(supabase);
    if (!identity) {
      try {
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        // Cookie clear below still forces reauthentication.
      }
      await clearSessionPolicyCookies();
      throw new AppError(
        "UNAUTHENTICATED",
        "Your session policy could not be verified. Sign in again to continue.",
      );
    }
    await enforceSessionPolicy({
      isGlobalSuperAdmin: isGlobalSuperAdminRole(roles),
      identity,
    });
  }

  return {
    user: appUser as AppUser,
    roles,
    moduleRoles,
  };
});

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

export async function requireGlobalSuperAdmin(): Promise<SessionUser> {
  const session = await requireActiveUser();
  if (!isGlobalSuperAdminRole(session.roles)) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  return session;
}

/**
 * Data Protection authority.
 * Legacy SUPER_ADMIN remains inside isGlobalSuperAdminRole for existing
 * console checks. It does not receive restore or Trash access.
 */
export async function requireCanonicalGlobalSuperAdmin(): Promise<SessionUser> {
  const session = await requireActiveUser();
  if (!session.roles.includes("GLOBAL_SUPER_ADMIN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  return session;
}

export async function requireModuleAdmin(moduleCode: OsModule | string): Promise<SessionUser> {
  const session = await requireActiveUser();
  const code = String(moduleCode).toUpperCase();
  if (isGlobalSuperAdminRole(session.roles)) {
    return session;
  }
  if (hasModuleAdminFor(session.moduleRoles, code)) {
    return session;
  }
  // Legacy: SUPER_ADMIN already covered by isGlobalSuperAdminRole.
  // MODULE_ADMIN in user_roles alone is not enough without module assignment.
  if (isOsModule(code)) {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase.rpc("is_module_admin", { p_module: code });
    if (!error && data === true) {
      return session;
    }
  }
  throw new AppError("FORBIDDEN", "You do not have access.");
}

/** @deprecated Prefer requireAcademicAdmin / requireModuleAdmin('ACADEMICS'). */
export async function requireAcademicAdmin(): Promise<SessionUser> {
  return requireModuleAdmin("ACADEMICS");
}

/** @deprecated Prefer requireGlobalSuperAdmin or requireModuleAdmin. */
export async function requireSuperAdmin(): Promise<SessionUser> {
  return requireAcademicAdmin();
}

export { isGlobalSuperAdminRole, isModuleAdminRole, hasModuleAdminFor };
