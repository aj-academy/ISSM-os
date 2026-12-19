import "server-only";

import { cache } from "react";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { isStatementTimeoutError, shouldRetryTransientRead } from "@/lib/network/statement-timeout";
import { logger } from "@/lib/logger/logger";
import { type OsModule, OS_MODULES, isOsModule } from "@/lib/modules/catalog";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  requireActiveUser,
  requireGlobalSuperAdmin,
  type SessionUser,
} from "@/server/authz/require-user";
import { assertHasRole } from "@/server/authz/policies";
import {
  type RoleCode,
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
  satisfiesAdminRole,
} from "@/types/roles";

/**
 * Request-scoped module access list for a user id.
 * When the caller matches the cached active session, skips redundant role probes.
 */
export const listAuthorizedModules = cache(async (userId: string): Promise<OsModule[]> => {
  const session = await requireActiveUser().catch(() => null);
  if (session && session.user.id === userId) {
    if (isGlobalSuperAdminRole(session.roles)) {
      return [...OS_MODULES];
    }
    if (Array.isArray(session.authorizedModules)) {
      return session.authorizedModules;
    }
  }

  const supabase = await createAuthenticatedServerClient();

  if (!session || session.user.id !== userId) {
    // Caller may already have a session for a different path; fall back to DB + GSA check.
    const { data: roleRows } = await supabase
      .from("user_roles")
      .select("status, roles!inner(code)")
      .eq("user_id", userId)
      .eq("status", "ACTIVE");
    const isGsa = (roleRows ?? []).some((row) => {
      const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      return role?.code === "GLOBAL_SUPER_ADMIN" || role?.code === "SUPER_ADMIN";
    });
    if (isGsa) {
      return [...OS_MODULES];
    }
  }

  // Transient PostgREST/connection failures under concurrent staff load must
  // not permanently deny module access for an otherwise valid session.
  const { withBoundedRetry } = await import("@/lib/network/bounded-retry");
  let data: { module: string }[] | null = null;
  try {
    const result = await withBoundedRetry(
      async () => {
        const probe = await supabase
          .from("user_module_access")
          .select("module")
          .eq("user_id", userId)
          .eq("status", "ACTIVE");
        if (probe.error) {
          const code = probe.error.code ?? "";
          const message = probe.error.message ?? "";
          if (isStatementTimeoutError(probe.error)) {
            logger.error("Failed to load module access", { userId, code });
            throw new AppError("INTERNAL_ERROR");
          }
          if (shouldRetryTransientRead(probe.error)) {
            throw Object.assign(new Error(message || code || "module_access_transient"), {
              code,
            });
          }
          logger.error("Failed to load module access", { userId, code });
          throw new AppError("INTERNAL_ERROR");
        }
        return probe.data;
      },
      {
        attempts: 3,
        baseDelayMs: 200,
        shouldRetry: (error) => !(isAppError(error)) && shouldRetryTransientRead(error),
      },
    );
    data = result;
  } catch (error) {
    if (isAppError(error)) throw error;
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code ?? "UNKNOWN")
        : "UNKNOWN";
    logger.error("Failed to load module access", { userId, code });
    throw new AppError("INTERNAL_ERROR");
  }

  return (data ?? [])
    .map((row) => row.module)
    .filter(isOsModule);
});

export async function userHasModule(userId: string, moduleCode: OsModule) {
  const modules = await listAuthorizedModules(userId);
  return modules.includes(moduleCode);
}

export const requireModule = cache(async (moduleCode: OsModule): Promise<SessionUser> => {
  const session = await requireActiveUser();
  if (isGlobalSuperAdminRole(session.roles)) {
    return session;
  }
  const allowed = await userHasModule(session.user.id, moduleCode);
  if (!allowed) {
    throw new AppError("FORBIDDEN", "You do not have access to this ISSM module.");
  }
  return session;
});

export async function requireModuleRole(
  moduleCode: OsModule,
  required: RoleCode[],
): Promise<SessionUser> {
  const session = await requireModule(moduleCode);
  if (
    satisfiesAdminRole(session.roles, required, session.moduleRoles, moduleCode)
  ) {
    return session;
  }
  // MODULE_ADMIN for this module satisfies SUPER_ADMIN / MODULE_ADMIN requirements.
  if (
    required.some((role) => role === "SUPER_ADMIN" || role === "MODULE_ADMIN") &&
    (isGlobalSuperAdminRole(session.roles) ||
      hasModuleAdminFor(session.moduleRoles, moduleCode))
  ) {
    return session;
  }
  assertHasRole(session.roles, required);
  return session;
}

export async function requireAcademicRole(required: RoleCode[]): Promise<SessionUser> {
  return requireModuleRole("ACADEMICS", required);
}

/** Placement Head (MODULE_ADMIN / GSA) or Placement Coordinator for operational work. */
export async function requirePlacementOperator(): Promise<SessionUser> {
  const session = await requireModule("PLACEMENTS");
  if (isGlobalSuperAdminRole(session.roles)) {
    return session;
  }
  if (hasModuleAdminFor(session.moduleRoles, "PLACEMENTS")) {
    return session;
  }
  if (
    session.roles.includes("PLACEMENT_COORDINATOR") ||
    session.moduleRoles.some(
      (row) => row.module.toUpperCase() === "PLACEMENTS" && row.role === "PLACEMENT_COORDINATOR",
    )
  ) {
    return session;
  }
  throw new AppError("FORBIDDEN", "You do not have access.");
}

export async function grantModuleAccess(input: {
  institutionId: string;
  userId: string;
  module: OsModule;
  grantedBy: string | null;
}) {
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.from("user_module_access").upsert(
    {
      institution_id: input.institutionId,
      user_id: input.userId,
      module: input.module,
      status: "ACTIVE",
      granted_by: input.grantedBy,
    },
    { onConflict: "user_id,module" },
  );
  if (error) {
    logger.error("Module access grant failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}
