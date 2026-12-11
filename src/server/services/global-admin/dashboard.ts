import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { OS_MODULES, isOsModule, type OsModule } from "@/lib/modules/catalog";
import { PLATFORM_AUDIT_ACTIONS } from "@/lib/super-admin/kpi-definitions";
import {
  auditAreaFromRecord,
  platformAuditActionLabel,
  sanitizeAuditRecord,
  summarizePlatformAudit,
} from "@/lib/super-admin/audit-display";
import { applyInstitutionalUserScope } from "@/lib/identity/data-class";
import {
  filterAuditLogsByDataClass,
  resolveInstitutionalUserScopeOptions,
} from "@/server/identity/user-scope";
import { combineOperationalStatuses, mergeOperationalUserIds } from "@/lib/super-admin/operational-campus";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadSuperAdminCampusView } from "@/server/services/campuses/access";

export type GlobalSuperAdminDashboardDto = {
  kpis: {
    totalUsers: number;
    activeUsers: number;
    inactiveUsers: number;
    moduleAdmins: number;
    academicsAccess: number;
    admissionsAccess: number;
    placementsAccess: number;
  };
  moduleAdminByModule: Record<OsModule, number>;
  operationalCampus: { code: string; name: string } | null;
  attention: Array<{ id: string; title: string; detail: string; href: string }>;
  recentActivity: Array<{
    id: string;
    at: string;
    action: string;
    actionLabel: string;
    summary: string;
    area: string;
    actorName: string | null;
  }>;
  recentActivityError: string | null;
  timings?: Record<string, number>;
};

export type GlobalSuperAdminDashboardOptions = {
  /** Client-stamped campus after cookie switch; rejects stale responses. */
  expectedCampusId?: unknown;
  /** Client expects institution-wide All (no campus cookie). */
  expectAllCampuses?: boolean;
  debugTiming?: boolean;
};

function uniqueCount(ids: Iterable<string>) {
  return new Set(ids).size;
}

const ID_PAGE = 1000;
const STATUS_CHUNK = 200;
const ACCESS_CHUNK = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function collectUserIds(
  load: (from: number, to: number) => Promise<{ ids: Array<string | null>; error: { code?: string } | null }>,
): Promise<string[]> {
  const ids: string[] = [];
  for (let page = 0; page < 20; page += 1) {
    const from = page * ID_PAGE;
    const { ids: batch, error } = await load(from, from + ID_PAGE - 1);
    if (error) {
      logger.error("Dashboard id page failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const id of batch) if (id) ids.push(id);
    if (batch.length < ID_PAGE) return ids;
  }
  throw new AppError("INTERNAL_ERROR");
}

async function countHead(
  run: () => PromiseLike<{ count: number | null; error: { code?: string } | null }>,
): Promise<number> {
  const { count, error } = await run();
  if (error) {
    logger.error("Dashboard count failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return count ?? 0;
}

function chunkIds(ids: string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size));
  }
  return chunks;
}

async function mapLimited<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]!);
    }
  });
  await Promise.all(runners);
  return results;
}

function parseExpectedCampusId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

export async function getGlobalSuperAdminDashboard(
  options?: GlobalSuperAdminDashboardOptions,
): Promise<GlobalSuperAdminDashboardDto> {
  const wall0 = Date.now();
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  const tParallel = Date.now();
  const [campusView, userScopeOptions, auditRes] = await Promise.all([
    loadSuperAdminCampusView(),
    resolveInstitutionalUserScopeOptions(supabase, institutionId, session.user.id),
    supabase
      .from("audit_logs")
      .select(
        "id, created_at, action, entity_type, entity_id, metadata, before_json, after_json, actor_user_id",
      )
      .eq("institution_id", institutionId)
      .in("action", [...PLATFORM_AUDIT_ACTIONS])
      .order("created_at", { ascending: false })
      .limit(12),
  ]);
  const parallelMs = Date.now() - tParallel;

  const selectedCampus = campusView?.selected ?? null;
  const selectedCampusId = selectedCampus?.id ?? null;

  if (options?.expectAllCampuses === true && selectedCampusId) {
    throw new AppError("CONFLICT", "Campus view changed. Retry the switch.");
  }
  const expectedCampusId = parseExpectedCampusId(options?.expectedCampusId);
  if (expectedCampusId && expectedCampusId !== selectedCampusId) {
    throw new AppError("CONFLICT", "Campus view changed. Retry the switch.");
  }
  if (
    options?.expectedCampusId !== undefined &&
    options?.expectedCampusId !== null &&
    !expectedCampusId &&
    options?.expectAllCampuses !== true
  ) {
    // Non-UUID expected campus id is ignored; cookie remains source of truth.
  }

  const { data: rawAuditRows, error: auditError } = auditRes;
  const auditRows =
    auditError || !rawAuditRows
      ? rawAuditRows
      : await filterAuditLogsByDataClass(supabase, rawAuditRows, session.user.id, {
          columnPresent: userScopeOptions.columnPresent,
          actorDataClass: userScopeOptions.actorDataClass,
        });

  const tPopulation = Date.now();
  let populationIds: Set<string> | null = null;
  if (selectedCampus) {
    const [staffIds, studentIds] = await Promise.all([
      collectUserIds(async (from, to) => {
        const { data, error } = await supabase
          .from("user_campus_access")
          .select("user_id")
          .eq("institution_id", institutionId)
          .eq("campus_id", selectedCampus.id)
          .eq("status", "ACTIVE")
          .order("user_id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.user_id), error };
      }),
      collectUserIds(async (from, to) => {
        const { data, error } = await supabase
          .from("student_profiles")
          .select("user_id")
          .eq("institution_id", institutionId)
          .eq("current_campus_id", selectedCampus.id)
          .order("user_id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.user_id), error };
      }),
    ]);
    populationIds = mergeOperationalUserIds(staffIds, studentIds);
  }
  const populationMs = Date.now() - tPopulation;

  const statusPages: Array<{ id: string; status: string }>[] = [];
  let totalUsers = 0;
  let activeUsers = 0;
  let inactiveUsers = 0;

  const accessByModule: Record<OsModule, Set<string>> = {
    ACADEMICS: new Set(),
    ADMISSIONS: new Set(),
    PLACEMENTS: new Set(),
  };
  const adminByModule: Record<OsModule, Set<string>> = {
    ACADEMICS: new Set(),
    ADMISSIONS: new Set(),
    PLACEMENTS: new Set(),
  };
  const allAdminUsers = new Set<string>();
  let inactiveIds = new Set<string>();

  const tScoped = Date.now();
  if (!populationIds) {
    // Institution-wide: head counts + one scoped id set, then scan grant tables once
    // (grant tables are typically smaller than chunking every user id).
    const [total, active, inactive, scopedIds] = await Promise.all([
      countHead(() =>
        applyInstitutionalUserScope(
          supabase.from("users").select("id", { count: "exact", head: true }).eq("institution_id", institutionId),
          userScopeOptions,
        ),
      ),
      countHead(() =>
        applyInstitutionalUserScope(
          supabase
            .from("users")
            .select("id", { count: "exact", head: true })
            .eq("institution_id", institutionId)
            .eq("status", "ACTIVE"),
          userScopeOptions,
        ),
      ),
      countHead(() =>
        applyInstitutionalUserScope(
          supabase
            .from("users")
            .select("id", { count: "exact", head: true })
            .eq("institution_id", institutionId)
            .in("status", ["INACTIVE", "SUSPENDED"]),
          userScopeOptions,
        ),
      ),
      collectUserIds(async (from, to) => {
        const { data, error } = await applyInstitutionalUserScope(
          supabase.from("users").select("id").eq("institution_id", institutionId),
          userScopeOptions,
        )
          .order("id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.id), error };
      }),
    ]);
    totalUsers = total;
    activeUsers = active;
    inactiveUsers = inactive;
    const scopedUserIds = new Set(scopedIds);

    const [, , inactiveList] = await Promise.all([
      collectUserIds(async (from, to) => {
        const { data, error } = await supabase
          .from("user_module_access")
          .select("user_id, module")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .order("user_id", { ascending: true })
          .range(from, to);
        if (error) return { ids: [], error };
        for (const row of data ?? []) {
          if (!isOsModule(row.module)) continue;
          if (!scopedUserIds.has(row.user_id)) continue;
          accessByModule[row.module].add(row.user_id);
        }
        return { ids: (data ?? []).map((row) => row.user_id), error: null };
      }),
      collectUserIds(async (from, to) => {
        const { data, error } = await supabase
          .from("user_module_roles")
          .select("user_id, status, modules!inner(code, status), roles!inner(code)")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .order("user_id", { ascending: true })
          .range(from, to);
        if (error) return { ids: [], error };
        for (const row of data ?? []) {
          const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
          const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
          if (!moduleRow || moduleRow.status !== "ACTIVE" || !role) continue;
          if (role.code !== "MODULE_ADMIN" || !isOsModule(moduleRow.code)) continue;
          if (!scopedUserIds.has(row.user_id)) continue;
          adminByModule[moduleRow.code].add(row.user_id);
          allAdminUsers.add(row.user_id);
        }
        return { ids: (data ?? []).map((row) => row.user_id), error: null };
      }),
      collectUserIds(async (from, to) => {
        const { data, error } = await applyInstitutionalUserScope(
          supabase
            .from("users")
            .select("id")
            .eq("institution_id", institutionId)
            .in("status", ["INACTIVE", "SUSPENDED"]),
          userScopeOptions,
        )
          .order("id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.id), error };
      }),
    ]);
    inactiveIds = new Set(inactiveList);
  } else {
    const ids = [...populationIds];
    const statusChunks = chunkIds(ids, STATUS_CHUNK);
    const statusResults = await mapLimited(statusChunks, 4, async (chunk) => {
      const { data, error } = await applyInstitutionalUserScope(
        supabase
          .from("users")
          .select("id, status")
          .eq("institution_id", institutionId)
          .in("id", chunk),
        userScopeOptions,
      );
      if (error) {
        logger.error("Dashboard campus user status failed", { code: error.code });
        throw new AppError("INTERNAL_ERROR");
      }
      return data ?? [];
    });
    for (const page of statusResults) statusPages.push(page);
    const totals = combineOperationalStatuses(statusPages);
    totalUsers = totals.total;
    activeUsers = totals.active;
    inactiveUsers = totals.inactive;
    populationIds = new Set(statusPages.flat().map((row) => row.id));
    inactiveIds = new Set(
      statusPages
        .flat()
        .filter((row) => row.status === "INACTIVE" || row.status === "SUSPENDED")
        .map((row) => row.id),
    );

    // Campus-scoped: only query grants for the campus population (no institution-wide scan).
    await mapLimited(chunkIds([...populationIds], ACCESS_CHUNK), 4, async (chunk) => {
      const [accessRes, rolesRes] = await Promise.all([
        supabase
          .from("user_module_access")
          .select("user_id, module")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .in("user_id", chunk),
        supabase
          .from("user_module_roles")
          .select("user_id, status, modules!inner(code, status), roles!inner(code)")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .in("user_id", chunk),
      ]);
      if (accessRes.error) {
        logger.error("Dashboard campus module access failed", { code: accessRes.error.code });
        throw new AppError("INTERNAL_ERROR");
      }
      if (rolesRes.error) {
        logger.error("Dashboard campus module roles failed", { code: rolesRes.error.code });
        throw new AppError("INTERNAL_ERROR");
      }
      for (const row of accessRes.data ?? []) {
        if (!isOsModule(row.module)) continue;
        accessByModule[row.module].add(row.user_id);
      }
      for (const row of rolesRes.data ?? []) {
        const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
        const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
        if (!moduleRow || moduleRow.status !== "ACTIVE" || !role) continue;
        if (role.code !== "MODULE_ADMIN" || !isOsModule(moduleRow.code)) continue;
        adminByModule[moduleRow.code].add(row.user_id);
        allAdminUsers.add(row.user_id);
      }
    });
  }
  const scopedMs = Date.now() - tScoped;

  const inactiveHolders = new Set<string>();
  for (const moduleIds of Object.values(accessByModule)) {
    for (const userId of moduleIds) if (inactiveIds.has(userId)) inactiveHolders.add(userId);
  }
  const inactiveWithGrants = inactiveHolders.size;

  const attention: GlobalSuperAdminDashboardDto["attention"] = [];
  for (const osModule of OS_MODULES) {
    if (adminByModule[osModule].size === 0) {
      attention.push({
        id: `no-admin-${osModule}`,
        title: `No active ${osModule.charAt(0)}${osModule.slice(1).toLowerCase()} Module Admin`,
        detail: `Assign a Module Admin so ${osModule.toLowerCase()} governance remains covered.`,
        href: "/super-admin/admins",
      });
    }
  }
  if (inactiveWithGrants > 0) {
    attention.push({
      id: "inactive-with-grants",
      title: `${inactiveWithGrants} inactive user(s) still hold module grants`,
      detail: "Review Module Access for inactive accounts that retain ACTIVE grants.",
      href: "/super-admin/module-access",
    });
  }

  const nameLookupIds = [
    ...new Set(
      (auditRows ?? []).flatMap((row) =>
        [row.entity_id, row.actor_user_id].filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        ),
      ),
    ),
  ];
  const nameById = new Map<string, string>();
  if (nameLookupIds.length > 0) {
    const { data: extras, error: nameError } = await supabase
      .from("users")
      .select("id, full_name")
      .eq("institution_id", institutionId)
      .in("id", nameLookupIds);
    if (nameError) {
      logger.error("Dashboard activity names failed", { code: nameError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of extras ?? []) nameById.set(row.id, row.full_name);
  }

  const recentActivity = (auditError ? [] : auditRows ?? []).map((row) => {
    const metadata = sanitizeAuditRecord(
      (row.metadata ?? {}) as Record<string, unknown>,
    );
    const before = sanitizeAuditRecord(
      (row.before_json ?? null) as Record<string, unknown> | null,
    );
    const after = sanitizeAuditRecord(
      (row.after_json ?? null) as Record<string, unknown> | null,
    );
    const targetName = row.entity_id ? nameById.get(row.entity_id) ?? null : null;
    return {
      id: row.id,
      at: row.created_at,
      action: row.action,
      actionLabel: platformAuditActionLabel(row.action),
      summary: summarizePlatformAudit({
        action: row.action,
        entityType: row.entity_type,
        metadata,
        before,
        after,
        targetName,
      }),
      area: auditAreaFromRecord({
        action: row.action,
        entityType: row.entity_type,
        metadata,
      }),
      actorName: row.actor_user_id ? nameById.get(row.actor_user_id) ?? null : null,
    };
  });

  const dto: GlobalSuperAdminDashboardDto = {
    operationalCampus: selectedCampus
      ? { code: selectedCampus.code, name: selectedCampus.name }
      : null,
    kpis: {
      totalUsers,
      activeUsers,
      inactiveUsers,
      moduleAdmins: uniqueCount(allAdminUsers),
      academicsAccess: accessByModule.ACADEMICS.size,
      admissionsAccess: accessByModule.ADMISSIONS.size,
      placementsAccess: accessByModule.PLACEMENTS.size,
    },
    moduleAdminByModule: {
      ACADEMICS: adminByModule.ACADEMICS.size,
      ADMISSIONS: adminByModule.ADMISSIONS.size,
      PLACEMENTS: adminByModule.PLACEMENTS.size,
    },
    attention,
    recentActivity,
    recentActivityError: auditError ? "Recent activity could not be loaded." : null,
  };

  if (options?.debugTiming) {
    dto.timings = {
      parallelMs,
      populationMs,
      scopedMs,
      totalMs: Date.now() - wall0,
    };
  }
  return dto;
}
