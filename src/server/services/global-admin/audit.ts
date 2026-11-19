import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { isOsModule } from "@/lib/modules/catalog";
import {
  actionsForCategory,
  AUDIT_FILTER_ACTION_OPTIONS,
  auditActionLabel,
  isAuditCategory,
  type AuditCategory,
} from "@/lib/super-admin/audit-catalogue";
import {
  auditAreaFromRecord,
  auditCategoryFromRecord,
  extractCampusIdFromAudit,
  formatActorRole,
  moduleFromAudit,
  resolveEntityLabel,
  sanitizeAuditRecord,
  summarizePlatformAudit,
} from "@/lib/super-admin/audit-display";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { filterAuditLogsByDataClass } from "@/server/identity/user-scope";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const AUDIT_TRAIL_DEFAULT_PAGE_SIZE = 25;

export type PlatformAuditListFilters = {
  q?: string;
  action?: string;
  /** URL `category` — preferred. */
  category?: AuditCategory;
  /** @deprecated Prefer category. Kept for older bookmarks (`area=Platform`). */
  area?: string;
  role?: string;
  campusId?: string;
  module?: string;
  actorUserId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
  sort?: string;
};

export type PlatformAuditListItem = {
  id: string;
  createdAt: string;
  action: string;
  actionLabel: string;
  area: string;
  category: string;
  summary: string;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  /** Historical role stored on the event when present. */
  roleSource: "event" | "unavailable";
  targetName: string | null;
  entityLabel: string;
  module: string | null;
  campusId: string | null;
  campusName: string | null;
  campusLabel: string;
  /** No canonical success/failure column on audit_logs — always "Recorded". */
  result: "Recorded";
};

export type PlatformAuditDetail = PlatformAuditListItem & {
  entityType: string;
  entityId: string | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

export type PlatformAuditListResult = {
  items: PlatformAuditListItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  timeZone: string | null;
  actors: Array<{ id: string; full_name: string }>;
  campuses: Array<{ id: string; name: string }>;
  filterActions: Array<{ value: string; label: string }>;
  roles: Array<{ value: string; label: string }>;
};

function normalizePage(page?: number) {
  if (!page || Number.isNaN(page) || page < 1) return 1;
  return Math.floor(page);
}

function normalizePageSize(pageSize?: number) {
  if (!pageSize || Number.isNaN(pageSize)) return AUDIT_TRAIL_DEFAULT_PAGE_SIZE;
  return Math.min(100, Math.max(10, Math.floor(pageSize)));
}

function mapLegacyAreaToCategory(area?: string): AuditCategory | undefined {
  if (!area || area === "ALL") return undefined;
  switch (area) {
    case "Platform":
    case "Super Admin":
      return "SUPER_ADMIN";
    case "Academics":
      return "ACADEMICS";
    case "Admissions":
      return "ADMISSIONS";
    case "Placements":
    case "Placement":
      return "PLACEMENT";
    case "Campus / Organization":
    case "Campus":
      return "CAMPUS";
    case "System":
      return "SYSTEM";
    default:
      return undefined;
  }
}

function resolveCategory(filters: PlatformAuditListFilters): AuditCategory {
  if (filters.category && isAuditCategory(filters.category)) return filters.category;
  const fromArea = mapLegacyAreaToCategory(filters.area);
  return fromArea ?? "ALL";
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

async function loadUserMap(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  ids: string[],
) {
  const nameById = new Map<string, { full_name: string; email: string | null }>();
  if (ids.length === 0) return nameById;
  const { data } = await supabase.from("users").select("id, full_name, email").in("id", ids);
  for (const row of data ?? []) {
    nameById.set(row.id, { full_name: row.full_name, email: row.email ?? null });
  }
  return nameById;
}

async function loadCampusMap(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  ids: string[],
) {
  const byId = new Map<string, string>();
  const { data: all } = await supabase
    .from("campuses")
    .select("id, name")
    .eq("institution_id", institutionId)
    .order("display_order", { ascending: true });
  for (const row of all ?? []) byId.set(row.id, row.name);
  // Ensure requested ids are covered even if somehow outside order list.
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    const { data } = await supabase.from("campuses").select("id, name").in("id", missing);
    for (const row of data ?? []) byId.set(row.id, row.name);
  }
  return byId;
}

type RawAuditRow = {
  id: string;
  created_at: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  actor_user_id: string | null;
  actor_role: string | null;
  metadata: unknown;
  before_json: unknown;
  after_json: unknown;
  reason: string | null;
};

function mapRow(
  row: RawAuditRow,
  nameById: Map<string, { full_name: string; email: string | null }>,
  campusById: Map<string, string>,
): PlatformAuditListItem {
  const metadata = sanitizeAuditRecord((row.metadata ?? {}) as Record<string, unknown>);
  const before = sanitizeAuditRecord(
    (row.before_json ?? null) as Record<string, unknown> | null,
  );
  const after = sanitizeAuditRecord((row.after_json ?? null) as Record<string, unknown> | null);
  const moduleCode = moduleFromAudit(metadata);
  const actor = row.actor_user_id ? nameById.get(row.actor_user_id) : null;
  const targetUser = row.entity_id ? nameById.get(row.entity_id) : null;
  const targetName = targetUser?.full_name ?? null;
  const campusId = extractCampusIdFromAudit({ metadata, before, after });
  const campusName = campusId ? campusById.get(campusId) ?? null : null;
  const entityLabel = resolveEntityLabel({
    entityType: row.entity_type,
    entityId: row.entity_id,
    metadata,
    before,
    after,
    resolvedName:
      targetName ??
      (typeof after?.name === "string"
        ? after.name
        : typeof after?.code === "string"
          ? after.code
          : null),
  });

  return {
    id: row.id,
    createdAt: row.created_at,
    action: row.action,
    actionLabel: auditActionLabel(row.action),
    area: auditAreaFromRecord({
      action: row.action,
      entityType: row.entity_type,
      metadata,
    }),
    category: auditCategoryFromRecord({
      action: row.action,
      entityType: row.entity_type,
      metadata,
    }),
    summary: summarizePlatformAudit({
      action: row.action,
      entityType: row.entity_type,
      metadata,
      before,
      after,
      targetName: entityLabel !== "—" ? entityLabel : targetName,
    }),
    actorName: row.actor_user_id ? actor?.full_name ?? null : "System",
    actorEmail: actor?.email ?? null,
    actorRole: formatActorRole(row.actor_role),
    roleSource: row.actor_role ? "event" : "unavailable",
    targetName,
    entityLabel,
    module: moduleCode,
    campusId,
    campusName,
    campusLabel: campusName ?? (campusId ? "Campus" : "Institution-wide"),
    result: "Recorded",
  };
}

export async function listPlatformAuditLogs(
  filters: PlatformAuditListFilters = {},
): Promise<PlatformAuditListResult> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const page = normalizePage(filters.page);
  const pageSize = normalizePageSize(filters.pageSize);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const category = resolveCategory(filters);
  const timeZone = await getInstitutionTimezone(institutionId);

  const categoryActions = actionsForCategory(category);
  const actionFilter =
    filters.action && filters.action !== "ALL" ? filters.action : undefined;

  // Search that needs actor name resolution must run after enrichment — use bounded fetch.
  const q = filters.q?.trim() ?? "";
  const needsEnrichmentFilter = Boolean(
    q ||
      (filters.campusId && filters.campusId !== "ALL") ||
      (filters.module && filters.module !== "ALL") ||
      // Category lists that are incomplete for prefix-like unknowns still use SQL when possible.
      false,
  );

  let query = supabase
    .from("audit_logs")
    .select(
      "id, created_at, action, entity_type, entity_id, actor_user_id, actor_role, metadata, before_json, after_json, reason",
      { count: "exact" },
    )
    .eq("institution_id", institutionId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (actionFilter) {
    query = query.eq("action", actionFilter);
  } else if (categoryActions) {
    query = query.in("action", [...categoryActions]);
  }

  if (filters.actorUserId && filters.actorUserId !== "ALL") {
    query = query.eq("actor_user_id", filters.actorUserId);
  }
  if (filters.role && filters.role !== "ALL") {
    query = query.eq("actor_role", filters.role);
  }
  if (filters.from) {
    query = query.gte("created_at", filters.from);
  }
  if (filters.to) {
    query = query.lte("created_at", filters.to);
  }

  // Safe action/entity search via hardened ilike builder (no raw user interpolation into grammar).
  if (q && !needsEnrichmentFilter) {
    const orFilter = postgrestIlikeOr(["action", "entity_type", "entity_id"], q);
    if (orFilter) query = query.or(orFilter);
  }

  if (needsEnrichmentFilter) {
    // Bounded window for search/campus/module derived filters — still paginated after filter.
    // Prefer SQL filters above so this path is rare for common browsing.
    query = query.limit(800);
  } else {
    query = query.range(from, to);
  }

  const { data, error, count } = await query;
  if (error) {
    logger.error("Failed to list platform audit logs", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Audit activity could not be loaded.");
  }

  const rows = await filterAuditLogsByDataClass(
    supabase,
    (data ?? []) as RawAuditRow[],
    session.user.id,
  );
  const nameIds = [
    ...new Set(
      rows.flatMap((row) =>
        [row.actor_user_id, row.entity_id].filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        ),
      ),
    ),
  ];
  const nameById = await loadUserMap(supabase, nameIds);

  const campusIdsFromRows = rows
    .map((row) =>
      extractCampusIdFromAudit({
        metadata: sanitizeAuditRecord((row.metadata ?? {}) as Record<string, unknown>),
        before: sanitizeAuditRecord(
          (row.before_json ?? null) as Record<string, unknown> | null,
        ),
        after: sanitizeAuditRecord((row.after_json ?? null) as Record<string, unknown> | null),
      }),
    )
    .filter((id): id is string => Boolean(id));
  const campusById = await loadCampusMap(supabase, institutionId, campusIdsFromRows);

  let mapped = rows.map((row) => mapRow(row, nameById, campusById));

  if (filters.campusId && filters.campusId !== "ALL") {
    if (filters.campusId === "INSTITUTION") {
      mapped = mapped.filter((item) => !item.campusId);
    } else if (isUuid(filters.campusId)) {
      mapped = mapped.filter((item) => item.campusId === filters.campusId);
    }
  }

  if (filters.module && filters.module !== "ALL" && isOsModule(filters.module)) {
    mapped = mapped.filter((item) => item.module === filters.module);
  }

  if (q) {
    const needle = q.toLowerCase();
    mapped = mapped.filter((item) => {
      const haystack = [
        item.summary,
        item.actionLabel,
        item.action,
        item.actorName,
        item.entityLabel,
        item.targetName,
        item.area,
        item.module,
        item.campusName,
        item.campusLabel,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
  }

  const total = needsEnrichmentFilter ? mapped.length : (count ?? mapped.length);
  const items = needsEnrichmentFilter ? mapped.slice(from, from + pageSize) : mapped;

  // Actor filter options (recent distinct actors in institution trail).
  const { data: actorCandidates } = await supabase
    .from("audit_logs")
    .select("actor_user_id")
    .eq("institution_id", institutionId)
    .not("actor_user_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(200);
  const actorIds = [
    ...new Set(
      (actorCandidates ?? [])
        .map((row) => row.actor_user_id)
        .filter((id): id is string => typeof id === "string"),
    ),
  ];
  const actors: Array<{ id: string; full_name: string }> = [];
  if (actorIds.length > 0) {
    const actorMap = await loadUserMap(supabase, actorIds);
    for (const id of actorIds) {
      const person = actorMap.get(id);
      if (person) actors.push({ id, full_name: person.full_name });
    }
    actors.sort((a, b) => a.full_name.localeCompare(b.full_name));
  }

  const campuses = [...campusById.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const { data: roleRows } = await supabase
    .from("audit_logs")
    .select("actor_role")
    .eq("institution_id", institutionId)
    .not("actor_role", "is", null)
    .limit(200);
  const roleValues = [
    ...new Set(
      (roleRows ?? [])
        .map((row) => row.actor_role)
        .filter((value): value is string => typeof value === "string" && value.length > 0),
    ),
  ].sort();

  return {
    items,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    timeZone,
    actors,
    campuses,
    filterActions: AUDIT_FILTER_ACTION_OPTIONS.map((value) => ({
      value,
      label: auditActionLabel(value),
    })),
    roles: roleValues.map((value) => ({
      value,
      label: formatActorRole(value),
    })),
  };
}

export async function getPlatformAuditDetail(id: string): Promise<PlatformAuditDetail> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("audit_logs")
    .select(
      "id, created_at, action, entity_type, entity_id, actor_user_id, actor_role, metadata, before_json, after_json, reason, institution_id",
    )
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();

  if (error) {
    logger.error("Failed to load audit detail", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Audit record could not be loaded.");
  }
  if (!data) throw new AppError("NOT_FOUND", "Audit record not found.");
  const visibleRows = await filterAuditLogsByDataClass(
    supabase,
    [data as RawAuditRow],
    session.user.id,
  );
  if (visibleRows.length === 0) {
    throw new AppError("NOT_FOUND", "Audit record not found.");
  }

  const nameById = await loadUserMap(
    supabase,
    [data.actor_user_id, data.entity_id].filter(
      (value): value is string => typeof value === "string" && value.length > 0,
    ),
  );
  const campusById = await loadCampusMap(
    supabase,
    session.user.institution_id,
    [
      extractCampusIdFromAudit({
        metadata: sanitizeAuditRecord((data.metadata ?? {}) as Record<string, unknown>),
        before: sanitizeAuditRecord(
          (data.before_json ?? null) as Record<string, unknown> | null,
        ),
        after: sanitizeAuditRecord((data.after_json ?? null) as Record<string, unknown> | null),
      }),
    ].filter((value): value is string => Boolean(value)),
  );

  const mapped = mapRow(data as RawAuditRow, nameById, campusById);
  const metadata = sanitizeAuditRecord((data.metadata ?? {}) as Record<string, unknown>);
  const before = sanitizeAuditRecord(
    (data.before_json ?? null) as Record<string, unknown> | null,
  );
  const after = sanitizeAuditRecord((data.after_json ?? null) as Record<string, unknown> | null);

  return {
    ...mapped,
    entityType: data.entity_type,
    entityId: data.entity_id,
    reason: data.reason,
    metadata,
    before,
    after,
  };
}

/** Recent campus-related audit events for Organization campus detail. */
export async function listCampusRelatedAudit(campusId: string, limit = 10) {
  if (!isUuid(campusId)) {
    throw new AppError("VALIDATION_ERROR", "Campus is required.");
  }
  const result = await listPlatformAuditLogs({
    category: "CAMPUS",
    campusId,
    page: 1,
    pageSize: Math.min(25, Math.max(1, limit)),
  });
  // Also include events filtered by campusId that may sit outside CAMPUS category list.
  if (result.items.length < limit) {
    const broader = await listPlatformAuditLogs({
      category: "ALL",
      campusId,
      page: 1,
      pageSize: limit,
    });
    const seen = new Set(result.items.map((item) => item.id));
    for (const item of broader.items) {
      if (seen.has(item.id)) continue;
      result.items.push(item);
      if (result.items.length >= limit) break;
    }
  }
  return result.items.slice(0, limit);
}
