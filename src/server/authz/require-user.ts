import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { readAccessTokenClaims } from "@/lib/auth/session-policy-token";
import {
  classifySessionProbeError,
  isTransientSessionFailure,
} from "@/lib/auth/session-validation";
import { resolveStoredDataClass } from "@/lib/identity/data-class";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { isStatementTimeoutError, shouldRetryTransientRead } from "@/lib/network/statement-timeout";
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
  /**
   * ACTIVE user_campus_access campus ids for this actor, loaded with identity.
   * Request-scoped only — never treated as a client-supplied claim.
   */
  activeCampusIds?: string[];
  /** Verified-request users.data_class loaded alongside identity. */
  dataClass?: string;
  /** ACTIVE user_module_access module codes loaded alongside identity. */
  authorizedModules?: OsModule[];
};

const SPECULATIVE_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function decodeSupabaseAuthCookieValue(raw: string): string | null {
  const attempts = [raw];
  if (raw.includes("%")) {
    try {
      attempts.push(decodeURIComponent(raw));
    } catch {
      // Ignore malformed URI sequences.
    }
  }
  for (const candidate of attempts) {
    const body = candidate.startsWith("base64-")
      ? Buffer.from(candidate.slice("base64-".length), "base64url").toString("utf8")
      : candidate;
    try {
      const parsed = JSON.parse(body) as { access_token?: unknown };
      if (typeof parsed?.access_token === "string" && parsed.access_token.trim()) {
        return parsed.access_token.trim();
      }
    } catch {
      // Not JSON yet.
    }
  }
  return null;
}

/**
 * Unverified speculative cookie sub hint used strictly to overlap initial DB lookups
 * with supabase.auth.getUser(). Never trusted for authorization or returned if sub differs.
 */
async function readSpeculativeUserIdFromCookies(): Promise<string | null> {
  try {
    const store = await cookies();
    const all = store.getAll();
    const chunksByBase = new Map<string, Array<{ index: number; value: string }>>();
    for (const c of all) {
      if (!c.name.startsWith("sb-") || !c.name.includes("-auth-token")) continue;
      const chunkMatch = /^(.*-auth-token)\.(\d+)$/.exec(c.name);
      if (chunkMatch) {
        const base = chunkMatch[1]!;
        const list = chunksByBase.get(base) ?? [];
        list.push({ index: Number(chunkMatch[2]), value: c.value });
        chunksByBase.set(base, list);
      } else if (c.name.endsWith("-auth-token")) {
        chunksByBase.set(c.name, [{ index: 0, value: c.value }]);
      }
    }
    for (const chunks of chunksByBase.values()) {
      const joined = chunks
        .sort((a, b) => a.index - b.index)
        .map((c) => c.value)
        .join("");
      const token = decodeSupabaseAuthCookieValue(joined);
      if (!token) continue;
      const claims = readAccessTokenClaims(token);
      if (claims.userId && SPECULATIVE_UUID_RE.test(claims.userId)) {
        return claims.userId;
      }
    }
  } catch {
    // Non-Next request context (e.g. unit tests) — fall back sequentially.
  }
  return null;
}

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
  const [supabase, speculativeUserId] = await Promise.all([
    createAuthenticatedServerClient(),
    readSpeculativeUserIdFromCookies(),
  ]);

  const isExpiredJwtError = (err: { code?: string | null; message?: string | null } | null | undefined) =>
    Boolean(err && (err.code === "PGRST303" || /jwt expired/i.test(err.message ?? "")));

  // Statement timeouts (57014) must NEVER be retried — retrying a cancelled query
  // multiplies DB load and causes 30–100s cascading stalls.
  const isRetryableTransientError = (error: unknown) => {
    if (error instanceof AppError) return false;
    if (isStatementTimeoutError(error)) return false;
    return shouldRetryTransientRead(error);
  };

  const hasStatementTimeoutCause = (error: unknown): boolean => {
    if (isStatementTimeoutError(error)) return true;
    if (error && typeof error === "object" && "cause" in error) {
      return isStatementTimeoutError((error as { cause?: unknown }).cause);
    }
    return false;
  };

  const loadIdentityRecords = async (userId: string) => {
    const { withBoundedRetry } = await import("@/lib/network/bounded-retry");
    const { loadActiveCampusAccessRowsForUser } = await import(
      "@/server/services/campuses/session-campus-prefetch"
    );
    const loadModuleAccess = () => {
      try {
        return Promise.resolve(
          supabase
            .from("user_module_access")
            .select("module")
            .eq("user_id", userId)
            .eq("status", "ACTIVE"),
        ).catch(() => null);
      } catch {
        return Promise.resolve(null);
      }
    };

    type QueryError = { code?: string; message?: string } | null;
    const retrySoftResult = <T,>(
      label: string,
      operation: () => Promise<{ data: T; error: QueryError }>,
      options?: { allowMissingRelation?: boolean },
    ) =>
      withBoundedRetry(
        async () => {
          const result = await operation();
          if (!result.error) return result;
          if (isExpiredJwtError(result.error)) {
            throw new AppError("UNAUTHENTICATED", undefined, { cause: result.error });
          }
          const code = result.error.code ?? "";
          const message = result.error.message ?? "";
          if (isStatementTimeoutError(result.error)) {
            logger.error(`Failed to load ${label} (statement timeout)`, { userId, code });
            throw new AppError("INTERNAL_ERROR", undefined, { cause: result.error });
          }
          if (shouldRetryTransientRead(result.error)) {
            throw Object.assign(new Error(message || code || `${label}_transient`), { code });
          }
          if (
            options?.allowMissingRelation &&
            (code === "42P01" || code === "PGRST205")
          ) {
            return result;
          }
          logger.error(`Failed to load ${label}`, { userId, code });
          throw new AppError("INTERNAL_ERROR", undefined, { cause: result.error });
        },
        {
          attempts: 2,
          baseDelayMs: 200,
          shouldRetry: isRetryableTransientError,
        },
      ).catch((error: unknown) => {
        if (error instanceof AppError) throw error;
        const code = error && typeof error === "object" && "code" in error ? error.code : "UNKNOWN";
        logger.error(`Failed to load ${label}`, { code });
        throw new AppError("INTERNAL_ERROR", undefined, { cause: error });
      });

    return Promise.all([
      retrySoftResult("user roles", async () =>
        supabase.from("user_roles").select("status, roles!inner(code)").eq("user_id", userId),
      ),
      retrySoftResult(
        "user module roles",
        async () =>
          supabase
            .from("user_module_roles")
            .select("status, modules!inner(code, status), roles!inner(code)")
            .eq("user_id", userId),
        { allowMissingRelation: true },
      ),
      withBoundedRetry(
        async () => {
          const { data, error: userError } = await supabase
            .from("users")
            .select(
              "id, institution_id, email, full_name, phone, status, disabled_at, last_login_at, created_at, updated_at, data_class",
            )
            .eq("id", userId)
            .maybeSingle();
          if (userError) {
            const code = userError.code ?? "";
            const message = userError.message ?? "";
            if (isExpiredJwtError(userError)) {
              throw new AppError("UNAUTHENTICATED", undefined, { cause: userError });
            }
            if (isStatementTimeoutError(userError)) {
              logger.error("Failed to load application user", { userId, code });
              throw new AppError("INTERNAL_ERROR", undefined, { cause: userError });
            }
            if (shouldRetryTransientRead(userError)) {
              throw Object.assign(new Error(message || code || "user_load_transient"), { code });
            }
            logger.error("Failed to load application user", {
              userId,
              code,
            });
            throw new AppError("INTERNAL_ERROR", undefined, { cause: userError });
          }
          return data as Record<string, unknown> | null;
        },
        {
          attempts: 3,
          baseDelayMs: 200,
          shouldRetry: (error) => !(error instanceof AppError) && shouldRetryTransientRead(error),
        },
      ).catch((error: unknown) => {
        if (error instanceof AppError) throw error;
        const code = error && typeof error === "object" && "code" in error ? error.code : "UNKNOWN";
        logger.error("Failed to load application user", { code });
        throw new AppError("INTERNAL_ERROR", undefined, { cause: error });
      }),
      // Overlap campus-access and module-access RTTs with identity loads.
      loadActiveCampusAccessRowsForUser(userId),
      loadModuleAccess(),
    ]);
  };

  type IdentityParts = Awaited<ReturnType<typeof loadIdentityRecords>>;
  const { withBoundedRetry: withAuthRetry } = await import("@/lib/network/bounded-retry");
  let lastAuthProbeResult:
    | { data: { user: import("@supabase/supabase-js").User | null }; error: unknown }
    | null = null;
  const getUserPromise = withAuthRetry(
    async () => {
      const result = await supabase.auth
        .getUser()
        .catch((error: unknown) => ({ data: { user: null }, error }));
      lastAuthProbeResult = result;
      if (result.error) {
        const status = classifySessionProbeError(result.error);
        if (isTransientSessionFailure(status) && !isStatementTimeoutError(result.error)) {
          throw Object.assign(
            new Error(
              typeof result.error === "object" && result.error && "message" in result.error
                ? String((result.error as { message?: unknown }).message ?? "auth_transient")
                : "auth_transient",
            ),
            { code: "AUTH_TRANSIENT" },
          );
        }
      }
      return result;
    },
    {
      attempts: 3,
      baseDelayMs: 300,
      shouldRetry: (error: unknown) =>
        Boolean(
          error &&
            typeof error === "object" &&
            "code" in error &&
            (error as { code?: unknown }).code === "AUTH_TRANSIENT",
        ),
    },
  ).catch((error: unknown) => {
    // Exhausted transient retries — return the already-captured last probe result
    // without issuing another redundant supabase.auth.getUser() call.
    if (lastAuthProbeResult) {
      return lastAuthProbeResult;
    }
    return { data: { user: null }, error };
  });
  const speculativePromise: Promise<
    { ok: true; value: IdentityParts } | { ok: false; error: unknown } | null
  > = speculativeUserId
    ? loadIdentityRecords(speculativeUserId).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error }),
      )
    : Promise.resolve(null);

  const [
    {
      data: { user: authUser },
      error,
    },
    speculativeOutcome,
  ] = await Promise.all([getUserPromise, speculativePromise]);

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

  const resolveIdentityParts = async (): Promise<IdentityParts> => {
    if (speculativeUserId && speculativeUserId === authUser.id && speculativeOutcome) {
      if (speculativeOutcome.ok) {
        return speculativeOutcome.value;
      }
      // Never retry a speculative statement timeout (57014) sequentially — fail fast.
      if (hasStatementTimeoutCause(speculativeOutcome.error)) {
        throw speculativeOutcome.error;
      }
      if (isRetryableTransientError(speculativeOutcome.error)) {
        logger.warn("Speculative identity load missed transiently; retrying sequentially", {
          code:
            speculativeOutcome.error &&
            typeof speculativeOutcome.error === "object" &&
            "code" in speculativeOutcome.error
              ? String((speculativeOutcome.error as { code?: unknown }).code ?? "")
              : undefined,
        });
        return loadIdentityRecords(authUser.id);
      }
      throw speculativeOutcome.error;
    }
    return loadIdentityRecords(authUser.id);
  };

  let identityParts = await resolveIdentityParts().catch(async (error: unknown) => {
    if (!isAppError(error) || error.code !== "UNAUTHENTICATED") throw error;
    // PGRST303 ("JWT expired") on DB lookup after getUser(): refresh session once.
    const { data: refreshed, error: refreshError } = await supabase.auth
      .refreshSession()
      .catch((err: unknown) => ({ data: { session: null }, error: err }));
    if (refreshError) {
      const status = classifySessionProbeError(refreshError);
      if (isTransientSessionFailure(status)) {
        throw new AppError(
          "INTERNAL_ERROR",
          "Authentication service temporarily unavailable. Please retry.",
          {
            cause: refreshError,
          },
        );
      }
      throw new AppError("UNAUTHENTICATED", undefined, { cause: refreshError });
    }
    if (!refreshed?.session) {
      throw error;
    }
    return loadIdentityRecords(authUser.id);
  });
  let [{ data: roleRows, error: roleError }, { data: moduleRoleRows, error: moduleRoleError }, appUser] =
    identityParts;

  if (isExpiredJwtError(roleError) || isExpiredJwtError(moduleRoleError)) {
    const { data: refreshed, error: refreshError } = await supabase.auth
      .refreshSession()
      .catch((err: unknown) => ({ data: { session: null }, error: err }));
    if (refreshError) {
      const status = classifySessionProbeError(refreshError);
      if (isTransientSessionFailure(status)) {
        throw new AppError(
          "INTERNAL_ERROR",
          "Authentication service temporarily unavailable. Please retry.",
          {
            cause: refreshError,
          },
        );
      }
      throw new AppError("UNAUTHENTICATED", undefined, { cause: refreshError });
    }
    if (!refreshed?.session) {
      throw new AppError("UNAUTHENTICATED", undefined, { cause: roleError ?? moduleRoleError });
    }
    identityParts = await loadIdentityRecords(authUser.id);
    [{ data: roleRows, error: roleError }, { data: moduleRoleRows, error: moduleRoleError }, appUser] =
      identityParts;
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

  const campusPrefetch = identityParts[3] as
    | { rows: Array<{ campus_id: string; institution_id: string }>; errorCode: string | null }
    | undefined;
  const activeCampusIds =
    campusPrefetch && !campusPrefetch.errorCode
      ? [
          ...new Set(
            campusPrefetch.rows
              .filter((row) => row.institution_id === (appUser as AppUser).institution_id)
              .map((row) => row.campus_id)
              .filter(Boolean),
          ),
        ]
      : undefined;

  const moduleAccessRes = identityParts[4] as
    | { data?: { module?: string }[] | null; error?: unknown }
    | null
    | undefined;
  const accessModules =
    moduleAccessRes && !moduleAccessRes.error && Array.isArray(moduleAccessRes.data)
      ? moduleAccessRes.data
          .map((row) => String(row?.module ?? ""))
          .filter(isOsModule)
      : null;
  const roleModules = moduleRoles
    .map((row) => String(row.module ?? ""))
    .filter(isOsModule);
  const authorizedModules =
    accessModules !== null
      ? [...new Set([...accessModules, ...roleModules])]
      : roleModules.length > 0
        ? [...new Set(roleModules)]
        : undefined;
  const dataClassRaw = (appUser as { data_class?: string | null }).data_class;

  return {
    user: appUser as AppUser,
    roles,
    moduleRoles,
    activeCampusIds,
    ...(dataClassRaw !== undefined ? { dataClass: resolveStoredDataClass(dataClassRaw) } : {}),
    ...(authorizedModules ? { authorizedModules } : {}),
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

/** Request-scoped: layout + page + list services share one module-admin check. */
export const requireModuleAdmin = cache(async (moduleCode: OsModule | string): Promise<SessionUser> => {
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
});

/** @deprecated Prefer requireAcademicAdmin / requireModuleAdmin('ACADEMICS'). */
export async function requireAcademicAdmin(): Promise<SessionUser> {
  return requireModuleAdmin("ACADEMICS");
}

/** @deprecated Prefer requireGlobalSuperAdmin or requireModuleAdmin. */
export async function requireSuperAdmin(): Promise<SessionUser> {
  return requireAcademicAdmin();
}

export { isGlobalSuperAdminRole, isModuleAdminRole, hasModuleAdminFor };
