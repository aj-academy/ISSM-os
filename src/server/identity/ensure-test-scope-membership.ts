import "server-only";

import { resolveStoredDataClass } from "@/lib/identity/data-class";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { isScopeTableMissing } from "@/server/identity/service-scope";

/**
 * Pure planner for TEST academic workflow scope grants.
 * REAL scopes and non-TEST users are never included.
 */
export function planVerifiedTestScopeMembershipGrants(input: {
  scopes: ReadonlyArray<{ id: string; kind: string | null | undefined }>;
  users: ReadonlyArray<{ id: string; dataClass: string | null | undefined; status?: string | null }>;
  requestedScopeIds: ReadonlyArray<string>;
  requestedUserIds: ReadonlyArray<string>;
}): { scopeIds: string[]; userIds: string[]; pairs: Array<{ scope_id: string; user_id: string }> } {
  const requestedScopes = new Set(input.requestedScopeIds.filter(Boolean));
  const requestedUsers = new Set(input.requestedUserIds.filter(Boolean));

  const scopeIds = [
    ...new Set(
      input.scopes
        .filter((scope) => requestedScopes.has(scope.id))
        .filter((scope) => String(scope.kind ?? "").trim().toUpperCase() === "TEST")
        .map((scope) => scope.id),
    ),
  ];

  const userIds = [
    ...new Set(
      input.users
        .filter((user) => requestedUsers.has(user.id))
        .filter((user) => resolveStoredDataClass(user.dataClass) === "TEST")
        .filter((user) => {
          const status = String(user.status ?? "ACTIVE").trim().toUpperCase();
          return status === "ACTIVE" || status === "";
        })
        .map((user) => user.id),
    ),
  ];

  const pairs: Array<{ scope_id: string; user_id: string }> = [];
  for (const scope_id of scopeIds) {
    for (const user_id of userIds) {
      pairs.push({ scope_id, user_id });
    }
  }
  return { scopeIds, userIds, pairs };
}

/**
 * Grants verified TEST users membership in verified TEST scopes so Class Teacher,
 * Mentor, and subject-faculty workflow rows remain operational_scope_visible.
 *
 * Never grants REAL scopes. Never promotes UNKNOWN/REAL users. Uses service role
 * only after the caller has already authorized the academic assignment write.
 */
export async function ensureVerifiedTestScopeMemberships(input: {
  scopeIds: ReadonlyArray<string | null | undefined>;
  userIds: ReadonlyArray<string | null | undefined>;
}): Promise<{ granted: number; skipped: boolean }> {
  const requestedScopeIds = [
    ...new Set(input.scopeIds.filter((id): id is string => Boolean(id && String(id).trim()))),
  ];
  const requestedUserIds = [
    ...new Set(input.userIds.filter((id): id is string => Boolean(id && String(id).trim()))),
  ];
  if (requestedScopeIds.length === 0 || requestedUserIds.length === 0) {
    return { granted: 0, skipped: true };
  }

  const supabase = createServiceRoleClient();

  const { data: scopes, error: scopeError } = await supabase
    .from("data_scopes")
    .select("id, kind")
    .in("id", requestedScopeIds);
  if (scopeError) {
    if (isScopeTableMissing(scopeError)) return { granted: 0, skipped: true };
    logger.error("TEST scope lookup failed during academic membership sync", {
      code: scopeError.code,
    });
    return { granted: 0, skipped: false };
  }

  const { data: users, error: userError } = await supabase
    .from("users")
    .select("id, data_class, status")
    .in("id", requestedUserIds);
  if (userError) {
    logger.error("TEST user lookup failed during academic membership sync", {
      code: userError.code,
    });
    return { granted: 0, skipped: false };
  }

  const plan = planVerifiedTestScopeMembershipGrants({
    scopes: (scopes ?? []).map((row) => ({
      id: String(row.id),
      kind: row.kind as string | null,
    })),
    users: (users ?? []).map((row) => ({
      id: String(row.id),
      dataClass: (row as { data_class?: string | null }).data_class ?? null,
      status: (row as { status?: string | null }).status ?? null,
    })),
    requestedScopeIds,
    requestedUserIds,
  });

  if (plan.pairs.length === 0) return { granted: 0, skipped: false };

  const { error: upsertError } = await supabase
    .from("data_scope_memberships")
    .upsert(plan.pairs, { onConflict: "scope_id,user_id", ignoreDuplicates: true });

  if (upsertError) {
    if (isScopeTableMissing(upsertError)) return { granted: 0, skipped: true };
    logger.error("TEST data_scope_memberships sync failed during academic assignment", {
      code: upsertError.code,
    });
    return { granted: 0, skipped: false };
  }

  return { granted: plan.pairs.length, skipped: false };
}

/** Resolve faculty_profiles.user_id for a faculty profile id (authenticated client). */
export async function resolveFacultyProfileUserId(
  facultyProfileId: string,
  // Authenticated Supabase client — typed as unknown to avoid deep generic instantiation.
  client: unknown,
): Promise<string | null> {
  const db = client as {
    from: (table: string) => {
      select: (cols: string) => {
        eq: (col: string, val: string) => {
          maybeSingle: () => PromiseLike<{
            data: { user_id?: string | null } | null;
            error: { code?: string } | null;
          }>;
        };
      };
    };
  };
  const { data, error } = await db
    .from("faculty_profiles")
    .select("user_id")
    .eq("id", facultyProfileId)
    .maybeSingle();
  if (error || !data?.user_id) return null;
  return String(data.user_id);
}
