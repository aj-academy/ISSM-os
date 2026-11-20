import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isServiceRoleConfigured as isEnvServiceRoleConfigured } from "@/lib/env/server";
import {
  dataClassColumnMissing,
  isIdentityVisibleToActor,
  resolveStoredDataClass,
  type DataClass,
} from "@/lib/identity/data-class";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import * as serviceRoleClientModule from "@/server/db/service-role-client";

type AuthedClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

export type InstitutionalUserScopeOptions = {
  storedDataClass: boolean;
  columnPresent: boolean;
  actorDataClass: DataClass | null;
};

type DbErrorLike = { code?: string | null; message?: string | null } | null | undefined;

const LOOKUP_CHUNK = 150;

function chunk<T>(values: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

/**
 * Probes whether stored `users.data_class` isolation is present, whether any
 * VERIFIED `REAL` accounts exist (in this institution when supplied), and what
 * `data_class` the acting user holds.
 */
export async function resolveInstitutionalUserScopeOptions(
  supabase: AuthedClient,
  institutionId?: string,
  actorUserId?: string,
): Promise<InstitutionalUserScopeOptions> {
  let probe = supabase.from("users").select("data_class");
  if (institutionId) probe = probe.eq("institution_id", institutionId);
  const { data, error } = await probe.eq("data_class", "REAL").limit(1);

  if (error) {
    if (dataClassColumnMissing(error)) {
      return { storedDataClass: false, columnPresent: false, actorDataClass: null };
    }
    logger.error("Failed to check institutional user scope", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  let resolvedActorId = actorUserId;
  if (!resolvedActorId && typeof supabase.auth?.getUser === "function") {
    const authRes = await supabase.auth.getUser().catch(() => null);
    resolvedActorId = authRes?.data?.user?.id;
  }

  let actorDataClass: DataClass | null = null;
  if (resolvedActorId) {
    const { data: selfRow, error: selfError } = await supabase
      .from("users")
      .select("data_class")
      .eq("id", resolvedActorId)
      .maybeSingle();
    if (!selfError && selfRow) {
      actorDataClass = resolveStoredDataClass(
        (selfRow as { data_class?: string | null }).data_class,
      );
    }
  }

  return {
    storedDataClass: (data?.length ?? 0) > 0,
    columnPresent: true,
    actorDataClass,
  };
}

/**
 * Resolves `users.data_class` for a batch of user ids using the service role
 * when configured (so cross-class `TEST` vs `REAL` rows are distinguishable
 * even behind `users_restrict_same_data_class` RLS), falling back to the
 * caller client in unit tests or minimal environments.
 */
async function loadUserDataClasses(
  supabase: AuthedClient,
  userIds: readonly string[],
): Promise<{ columnPresent: boolean; map: Map<string, DataClass> }> {
  const unique = [...new Set(userIds.filter(Boolean))];
  const map = new Map<string, DataClass>();
  if (unique.length === 0) return { columnPresent: true, map };

  const serviceConfigured =
    typeof serviceRoleClientModule.isServiceRoleConfigured === "function"
      ? serviceRoleClientModule.isServiceRoleConfigured()
      : isEnvServiceRoleConfigured();
  const reader = serviceConfigured ? serviceRoleClientModule.createServiceRoleClient() : supabase;
  for (const part of chunk(unique, LOOKUP_CHUNK)) {
    const { data, error } = (await reader
      .from("users")
      .select("id, data_class")
      .in("id", part)) as {
      data: Array<{ id?: string; data_class?: string | null }> | null;
      error: DbErrorLike;
    };
    if (error) {
      if (dataClassColumnMissing({ code: error.code ?? undefined, message: error.message ?? undefined })) {
        return { columnPresent: false, map: new Map() };
      }
      logger.error("Failed to resolve audit actor data class", { code: error.code ?? "UNKNOWN" });
      return { columnPresent: true, map };
    }
    for (const row of data ?? []) {
      if (row.id) {
        map.set(row.id, resolveStoredDataClass(row.data_class));
      }
    }
  }
  return { columnPresent: true, map };
}

/**
 * Defense-in-depth filter for `audit_logs` queries where `audit_logs_select_super_admin`
 * permits reading all institutional rows regardless of actor `data_class`.
 *
 * - Legacy schema (`data_class` column missing) -> returns `rows` unchanged.
 * - `TEST` actor -> keeps only rows whose `actor_user_id` (and user `entity_id`
 *   when present in `users`) belongs to `TEST`, hiding `REAL`/`UNKNOWN` and
 *   unattributed (`actor_user_id = null`) system logs unless targeting a `TEST` user.
 * - Non-`TEST` actor (`REAL`/`UNKNOWN`) -> drops any row whose `actor_user_id`
 *   or user `entity_id` belongs to `TEST` (and if `REAL`, only keeps `REAL` or
 *   unattributed system rows, hiding `UNKNOWN` when classified).
 */
export async function filterAuditLogsByDataClass<
  T extends {
    actor_user_id?: string | null;
    entity_type?: string | null;
    entity_id?: string | null;
  },
>(
  supabase: AuthedClient,
  rows: readonly T[],
  actorUserId: string,
  options: { columnPresent?: boolean; actorDataClass?: DataClass | null } = {},
): Promise<T[]> {
  if (rows.length === 0 || options.columnPresent === false) {
    return [...rows];
  }

  let actorClass = options.actorDataClass ?? null;
  if (!actorClass) {
    const { data: selfRow, error: selfError } = await supabase
      .from("users")
      .select("data_class")
      .eq("id", actorUserId)
      .maybeSingle();
    if (selfError) {
      if (dataClassColumnMissing(selfError)) return [...rows];
      return [...rows];
    }
    if (!selfRow) {
      return [...rows];
    }
    actorClass = resolveStoredDataClass((selfRow as { data_class?: string | null }).data_class);
  }

  const candidateIds = [
    ...new Set(
      rows
        .flatMap((row) => [row.actor_user_id, row.entity_id])
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];

  const { columnPresent, map } = await loadUserDataClasses(supabase, candidateIds);
  if (!columnPresent) {
    return [...rows];
  }

  return rows.filter((row) => {
    const isUserEntity =
      typeof row.entity_type === "string" &&
      row.entity_type.trim().toUpperCase() === "USER";
    const targetClass = row.entity_id ? map.get(row.entity_id) : undefined;
    if (targetClass && !isIdentityVisibleToActor(actorClass, targetClass, row.entity_id === actorUserId)) {
      return false;
    }
    if (isUserEntity && row.entity_id && !targetClass) {
      return false;
    }

    if (!row.actor_user_id) {
      if (actorClass === "TEST") {
        return targetClass === "TEST";
      }
      return true;
    }

    const rowActorClass = map.get(row.actor_user_id);
    if (!rowActorClass) {
      return false;
    }
    return isIdentityVisibleToActor(actorClass, rowActorClass, row.actor_user_id === actorUserId);
  });
}
