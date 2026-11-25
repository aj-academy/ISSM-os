import "server-only";

import { AppError } from "@/lib/errors/app-error";
import {
  dataClassColumnMissing,
  isIdentityVisibleToActor,
  resolveStoredDataClass,
} from "@/lib/identity/data-class";
import {
  canReadScopedRecord,
  type ActorScopeClass,
  type ScopeKind,
} from "@/lib/identity/scope-access";
import { createServiceRoleClient } from "@/server/db/service-role-client";

/**
 * REAL/TEST scope isolation for service-role (RLS-bypassing) reads.
 *
 * Migration 8 adds nullable `scope_id` columns plus restrictive RLS for the
 * `authenticated` role only. Service-role clients bypass RLS, so code paths that
 * read operational rows with the service role must apply the same rule in code:
 *
 *  - NULL scope_id  -> visible to non-TEST actors, hidden from TEST actors
 *  - TEST scope row -> visible only to TEST actors who are members of that scope
 *  - REAL scope row -> visible to non-TEST actors
 *
 * COMPATIBILITY: Migration 8 may not be applied yet. When the `scope_id` column
 * (or the `data_scopes` / `data_scope_memberships` tables) is missing, every
 * helper here behaves as legacy = allow and never throws for the missing column.
 * Only rows that actually carry a `scope_id` property are evaluated. A non-null
 * scope id that cannot be resolved to a REAL/TEST kind fails closed (hidden).
 *
 * Writes by the service role (e.g. external intake) keep NULL scope; scope
 * assignment for service-role inserts is intentionally out of scope here.
 */

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

type DbErrorLike = { code?: string | null; message?: string | null } | null | undefined;

export type ActorScopeContext = {
  actorKind: ActorScopeClass;
  actorScopeIds: string[];
  scopeKindById: Map<string, ScopeKind>;
  /** False when data_scopes / data_scope_memberships are missing (legacy = allow). */
  scopesAvailable: boolean;
  /** Scope ids already looked up in data_scopes (resolved or not), to avoid repeat queries. */
  lookedUpScopeIds?: Set<string>;
};

const LOOKUP_CHUNK = 150;

/** `scope_id` column missing (Postgres 42703 / PostgREST PGRST204 / message mentions it). */
export function isScopeColumnMissing(error: DbErrorLike): boolean {
  if (!error) return false;
  const message = String(error.message ?? "").toLowerCase();
  return error.code === "42703" || error.code === "PGRST204" || message.includes("scope_id");
}

/** `data_scopes` / `data_scope_memberships` relation missing. */
export function isScopeTableMissing(error: DbErrorLike): boolean {
  if (!error) return false;
  const message = String(error.message ?? "").toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    message.includes("data_scope") ||
    message.includes("schema cache")
  );
}

function chunk<T>(values: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

function toScopeKind(value: unknown): ScopeKind | null {
  const kind = String(value ?? "")
    .trim()
    .toUpperCase();
  return kind === "REAL" || kind === "TEST" ? kind : null;
}

function legacyContext(actorKind: ActorScopeClass = "UNKNOWN"): ActorScopeContext {
  return {
    actorKind,
    actorScopeIds: [],
    scopeKindById: new Map(),
    scopesAvailable: false,
    lookedUpScopeIds: new Set(),
  };
}

/**
 * Loads the acting user's stored data class and scope memberships.
 * Missing scope tables -> `scopesAvailable: false` (legacy = allow).
 */
export async function loadActorScopeContext(
  userId: string,
  service: ServiceClient = createServiceRoleClient(),
): Promise<ActorScopeContext> {
  const userRes = await service.from("users").select("data_class").eq("id", userId).maybeSingle();
  let actorKind: ActorScopeClass = "UNKNOWN";
  if (userRes.error) {
    if (!dataClassColumnMissing(userRes.error)) {
      throw new AppError("INTERNAL_ERROR", "Unable to verify data scope.");
    }
  } else if (userRes.data) {
    actorKind = resolveStoredDataClass((userRes.data as { data_class?: string | null }).data_class);
  }

  const memberships = await service
    .from("data_scope_memberships")
    .select("scope_id")
    .eq("user_id", userId);
  if (memberships.error) {
    if (isScopeTableMissing(memberships.error)) return legacyContext(actorKind);
    throw new AppError("INTERNAL_ERROR", "Unable to verify data scope.");
  }

  const actorScopeIds = [
    ...new Set(
      ((memberships.data ?? []) as Array<{ scope_id?: string | null }>)
        .map((row) => row.scope_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const ctx: ActorScopeContext = {
    actorKind,
    actorScopeIds,
    scopeKindById: new Map(),
    scopesAvailable: true,
    lookedUpScopeIds: new Set(),
  };
  if (actorScopeIds.length > 0) {
    await resolveScopeKinds(ctx, actorScopeIds, service);
  }
  return ctx;
}

/**
 * Batch-resolves scope ids that are not yet known to the context via data_scopes.
 * Unresolvable ids stay absent from `scopeKindById` and are therefore hidden.
 */
export async function resolveScopeKinds(
  ctx: ActorScopeContext,
  scopeIds: ReadonlyArray<string | null | undefined>,
  service?: ServiceClient,
): Promise<void> {
  if (!ctx.scopesAvailable) return;
  const looked = (ctx.lookedUpScopeIds ??= new Set());
  const pending = [
    ...new Set(scopeIds.filter((id): id is string => Boolean(id))),
  ].filter((id) => !ctx.scopeKindById.has(id) && !looked.has(id));
  if (pending.length === 0) return;

  const client = service ?? createServiceRoleClient();
  for (const ids of chunk(pending, LOOKUP_CHUNK)) {
    const res = await client.from("data_scopes").select("id, kind").in("id", ids);
    if (res.error) {
      if (isScopeTableMissing(res.error)) {
        ctx.scopesAvailable = false;
        return;
      }
      // Fail closed: leave these ids unresolved (hidden) and allow a later retry.
      continue;
    }
    for (const id of ids) looked.add(id);
    for (const row of (res.data ?? []) as Array<{ id?: string; kind?: string | null }>) {
      const kind = toScopeKind(row.kind);
      if (row.id && kind) ctx.scopeKindById.set(row.id, kind);
    }
  }
}

/**
 * Pure visibility check. `undefined` = the column was not selected / does not exist
 * (legacy = visible). `null` = unclassified row. A string must be resolved in
 * `ctx.scopeKindById` (see `resolveScopeKinds`) or it is hidden.
 */
export function isScopeVisibleToActor(
  ctx: ActorScopeContext,
  scopeId: string | null | undefined,
): boolean {
  if (!ctx.scopesAvailable) return true;
  if (scopeId === undefined) return true;
  if (scopeId === null || scopeId === "") {
    return canReadScopedRecord({
      actorKind: ctx.actorKind,
      actorScopeIds: ctx.actorScopeIds,
      recordScopeId: null,
      recordKind: null,
    });
  }
  const kind = ctx.scopeKindById.get(scopeId);
  if (!kind) return false;
  return canReadScopedRecord({
    actorKind: ctx.actorKind,
    actorScopeIds: ctx.actorScopeIds,
    recordScopeId: scopeId,
    recordKind: kind,
  });
}

/** Throws NOT_FOUND (existence is not leaked) when the scope is not visible. */
export function assertScopeVisibleToActor(
  ctx: ActorScopeContext,
  scopeId: string | null | undefined,
): void {
  if (isScopeVisibleToActor(ctx, scopeId)) return;
  throw new AppError("NOT_FOUND", "Record not found.");
}

/**
 * Synchronous row filter. Rows without a `scope_id` property (column missing) are visible.
 * Call `resolveScopeKinds` (or use `filterVisibleRows`) first so unknown scope ids are resolved.
 */
export function filterRowsByActorScope<T extends { scope_id?: string | null }>(
  rows: readonly T[],
  ctx: ActorScopeContext,
): T[] {
  if (!ctx.scopesAvailable) return [...rows];
  return rows.filter((row) =>
    Object.prototype.hasOwnProperty.call(row, "scope_id")
      ? isScopeVisibleToActor(ctx, row.scope_id ?? null)
      : true,
  );
}

/** Resolves unknown scope ids in one batch, then filters. */
export async function filterVisibleRows<T extends { scope_id?: string | null }>(
  rows: readonly T[],
  ctx: ActorScopeContext,
  service?: ServiceClient,
): Promise<T[]> {
  if (!ctx.scopesAvailable || rows.length === 0) return [...rows];
  await resolveScopeKinds(
    ctx,
    rows.map((row) => row.scope_id),
    service,
  );
  return filterRowsByActorScope(rows, ctx);
}

/**
 * Selects `columns, scope_id` and transparently retries without `scope_id` when the
 * column is missing (42703 / PGRST204). Pattern:
 *
 *   const res = await selectWithOptionalScope(
 *     (cols) => service.from("admission_leads").select(cols).eq("institution_id", id),
 *     "id, status",
 *   );
 *   const rows = await filterVisibleRows(res.data ?? [], ctx);
 */
export async function selectWithOptionalScope<R extends { error: DbErrorLike }>(
  run: (columns: string) => PromiseLike<R>,
  columns: string,
): Promise<R & { scopeColumnPresent: boolean }> {
  const scoped = await run(`${columns}, scope_id`);
  if (!isScopeColumnMissing(scoped.error)) {
    return { ...scoped, scopeColumnPresent: !scoped.error };
  }
  const legacy = await run(columns);
  return { ...legacy, scopeColumnPresent: false };
}

/**
 * Returns the subset of `ids` whose row in `table` is scope-visible to the actor.
 * Legacy (allow all) when scopes or the column are missing. Ids that do not exist
 * in `table` are not returned.
 */
export async function visibleIdsForTable(
  ctx: ActorScopeContext,
  table: string,
  ids: ReadonlyArray<string | null | undefined>,
  options: { service?: ServiceClient; idColumn?: string } = {},
): Promise<Set<string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Set();
  if (!ctx.scopesAvailable) return new Set(unique);

  const service = options.service ?? createServiceRoleClient();
  const idColumn = options.idColumn ?? "id";
  const visible = new Set<string>();
  for (const part of chunk(unique, LOOKUP_CHUNK)) {
    const res = await service.from(table).select(`${idColumn}, scope_id`).in(idColumn, part);
    if (res.error) {
      if (isScopeColumnMissing(res.error)) return new Set(unique);
      throw new AppError("INTERNAL_ERROR", "Unable to verify data scope.");
    }
    const rows = (res.data ?? []) as unknown as Array<Record<string, string | null | undefined>>;
    await resolveScopeKinds(
      ctx,
      rows.map((row) => row.scope_id),
      service,
    );
    for (const row of rows) {
      const id = row[idColumn];
      if (id && isScopeVisibleToActor(ctx, row.scope_id ?? null)) visible.add(id);
    }
  }
  return visible;
}

/**
 * Throws NOT_FOUND when the parent row exists and carries a scope that is not visible
 * to the actor. A missing row or missing column is legacy = allow (the caller's own
 * lookup reports its own not-found).
 */
export async function assertRowVisibleToActor(
  ctx: ActorScopeContext,
  table: string,
  id: string | null | undefined,
  options: { service?: ServiceClient; idColumn?: string } = {},
): Promise<void> {
  if (!id || !ctx.scopesAvailable) return;
  const service = options.service ?? createServiceRoleClient();
  const idColumn = options.idColumn ?? "id";
  const res = await service.from(table).select("scope_id").eq(idColumn, id).maybeSingle();
  if (res.error) {
    if (isScopeColumnMissing(res.error)) return;
    throw new AppError("INTERNAL_ERROR", "Unable to verify data scope.");
  }
  if (!res.data) return;
  const scopeId = (res.data as { scope_id?: string | null }).scope_id ?? null;
  await resolveScopeKinds(ctx, [scopeId], service);
  assertScopeVisibleToActor(ctx, scopeId);
}

/**
 * Resolves the default operational `scope_id` an acting user should stamp on new
 * service-role writes (mirrors `current_app_user_default_scope_id()`).
 */
export async function resolveActorWriteScopeId(
  userId: string,
  institutionId: string,
  service: ServiceClient = createServiceRoleClient(),
): Promise<string | null> {
  const ctx = await loadActorScopeContext(userId, service);
  if (!ctx.scopesAvailable) return null;
  if (ctx.actorKind === "TEST") {
    const owned = await service
      .from("data_scopes")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("kind", "TEST")
      .eq("owner_user_id", userId)
      .limit(1)
      .maybeSingle();
    if (!owned.error && owned.data?.id) return String(owned.data.id);
    const memberScope = ctx.actorScopeIds.find((id) => ctx.scopeKindById.get(id) === "TEST");
    return memberScope ?? null;
  }
  if (ctx.actorKind === "REAL") {
    const instScope = await service
      .from("data_scopes")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("kind", "REAL")
      .limit(1)
      .maybeSingle();
    return !instScope.error && instScope.data?.id ? String(instScope.data.id) : null;
  }
  return null;
}

/**
 * Checks whether a target user account's `data_class` is visible to `ctx`.
 * Missing column or missing user degrades cleanly for legacy tests.
 */
export async function isUserDataClassVisibleToActor(
  ctx: ActorScopeContext,
  targetUserId: string | null | undefined,
  service: ServiceClient = createServiceRoleClient(),
  actorUserId?: string,
): Promise<boolean> {
  if (!targetUserId) return ctx.actorKind !== "TEST";
  if (actorUserId && targetUserId === actorUserId) return true;
  if (!ctx.scopesAvailable) return true;
  const res = await service
    .from("users")
    .select("data_class")
    .eq("id", targetUserId)
    .maybeSingle();
  if (res.error) {
    if (dataClassColumnMissing(res.error)) return true;
    return false;
  }
  if (!res.data) return false;
  const targetClass = resolveStoredDataClass(
    (res.data as { data_class?: string | null }).data_class,
  );
  return isIdentityVisibleToActor(ctx.actorKind, targetClass, actorUserId === targetUserId);
}
