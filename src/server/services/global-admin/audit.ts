import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { isOsModule } from "@/lib/modules/catalog";
import {
  PLATFORM_AUDIT_ACTIONS,
  isPlatformAuditAction,
} from "@/lib/super-admin/kpi-definitions";
import {
  auditAreaFromRecord,
  formatActorRole,
  platformAuditActionLabel,
  sanitizeAuditRecord,
  summarizePlatformAudit,
} from "@/lib/super-admin/audit-display";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type PlatformAuditListFilters = {
  q?: string;
  action?: string;
  area?: "Platform" | "Academics" | "Admissions" | "Placements" | "ALL";
  actorUserId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export type PlatformAuditListItem = {
  id: string;
  createdAt: string;
  action: string;
  actionLabel: string;
  area: string;
  summary: string;
  actorName: string | null;
  actorRole: string | null;
  targetName: string | null;
  module: string | null;
};

export type PlatformAuditDetail = PlatformAuditListItem & {
  entityType: string;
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
  actors: Array<{ id: string; full_name: string }>;
};

function normalizePage(page?: number) {
  if (!page || Number.isNaN(page) || page < 1) return 1;
  return Math.floor(page);
}

function normalizePageSize(pageSize?: number) {
  if (!pageSize || Number.isNaN(pageSize)) return 20;
  return Math.min(50, Math.max(10, Math.floor(pageSize)));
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

  const needsMemoryFilter = Boolean(
    (filters.area && filters.area !== "ALL") || filters.q?.trim(),
  );

  let query = supabase
    .from("audit_logs")
    .select(
      "id, created_at, action, entity_type, entity_id, actor_user_id, actor_role, metadata, before_json, after_json, reason",
      { count: "exact" },
    )
    .eq("institution_id", institutionId)
    .in("action", [...PLATFORM_AUDIT_ACTIONS])
    .order("created_at", { ascending: false });

  if (filters.action && isPlatformAuditAction(filters.action)) {
    query = query.eq("action", filters.action);
  }
  if (filters.actorUserId) {
    query = query.eq("actor_user_id", filters.actorUserId);
  }
  if (filters.from) {
    query = query.gte("created_at", filters.from);
  }
  if (filters.to) {
    query = query.lte("created_at", filters.to);
  }

  if (needsMemoryFilter) {
    query = query.limit(300);
  } else {
    query = query.range(from, to);
  }

  const { data, error, count } = await query;
  if (error) {
    logger.error("Failed to list platform audit logs", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const rows = data ?? [];
  const nameIds = [
    ...new Set(
      rows.flatMap((row) =>
        [row.actor_user_id, row.entity_id].filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        ),
      ),
    ),
  ];
  const nameById = new Map<string, string>();
  if (nameIds.length > 0) {
    const { data: people } = await supabase
      .from("users")
      .select("id, full_name")
      .in("id", nameIds);
    for (const row of people ?? []) nameById.set(row.id, row.full_name);
  }

  const { data: actorCandidates } = await supabase
    .from("audit_logs")
    .select("actor_user_id")
    .eq("institution_id", institutionId)
    .in("action", [...PLATFORM_AUDIT_ACTIONS])
    .not("actor_user_id", "is", null)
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
    const { data: actorUsers } = await supabase
      .from("users")
      .select("id, full_name")
      .in("id", actorIds)
      .order("full_name", { ascending: true });
    for (const row of actorUsers ?? []) actors.push(row);
  }

  let mapped: PlatformAuditListItem[] = rows.map((row) => {
    const metadata = sanitizeAuditRecord(
      (row.metadata ?? {}) as Record<string, unknown>,
    );
    const before = sanitizeAuditRecord(
      (row.before_json ?? null) as Record<string, unknown> | null,
    );
    const after = sanitizeAuditRecord(
      (row.after_json ?? null) as Record<string, unknown> | null,
    );
    const moduleCode =
      typeof metadata?.module === "string" && isOsModule(metadata.module)
        ? metadata.module
        : null;
    const targetName = row.entity_id ? nameById.get(row.entity_id) ?? null : null;
    return {
      id: row.id,
      createdAt: row.created_at,
      action: row.action,
      actionLabel: platformAuditActionLabel(row.action),
      area: auditAreaFromRecord({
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
        targetName,
      }),
      actorName: row.actor_user_id ? nameById.get(row.actor_user_id) ?? null : null,
      actorRole: formatActorRole(row.actor_role),
      targetName,
      module: moduleCode,
    };
  });

  if (filters.area && filters.area !== "ALL") {
    mapped = mapped.filter((item) => item.area === filters.area);
  }

  const q = filters.q?.trim().toLowerCase();
  if (q) {
    mapped = mapped.filter((item) => {
      const haystack = [
        item.summary,
        item.actionLabel,
        item.actorName,
        item.targetName,
        item.area,
        item.module,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  const total = needsMemoryFilter ? mapped.length : (count ?? mapped.length);
  const items = needsMemoryFilter ? mapped.slice(from, from + pageSize) : mapped;
  return {
    items,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    actors,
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
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", "Audit record not found.");
  if (!isPlatformAuditAction(data.action)) {
    throw new AppError("FORBIDDEN", "This audit record is outside Super Admin platform scope.");
  }

  const nameIds = [data.actor_user_id, data.entity_id].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  const nameById = new Map<string, string>();
  if (nameIds.length > 0) {
    const { data: people } = await supabase.from("users").select("id, full_name").in("id", nameIds);
    for (const row of people ?? []) nameById.set(row.id, row.full_name);
  }

  const metadata = sanitizeAuditRecord((data.metadata ?? {}) as Record<string, unknown>);
  const before = sanitizeAuditRecord(
    (data.before_json ?? null) as Record<string, unknown> | null,
  );
  const after = sanitizeAuditRecord((data.after_json ?? null) as Record<string, unknown> | null);
  const moduleCode =
    typeof metadata?.module === "string" && isOsModule(metadata.module) ? metadata.module : null;
  const targetName = data.entity_id ? nameById.get(data.entity_id) ?? null : null;

  return {
    id: data.id,
    createdAt: data.created_at,
    action: data.action,
    actionLabel: platformAuditActionLabel(data.action),
    area: auditAreaFromRecord({
      action: data.action,
      entityType: data.entity_type,
      metadata,
    }),
    summary: summarizePlatformAudit({
      action: data.action,
      entityType: data.entity_type,
      metadata,
      before,
      after,
      targetName,
    }),
    actorName: data.actor_user_id ? nameById.get(data.actor_user_id) ?? null : null,
    actorRole: formatActorRole(data.actor_role),
    targetName,
    module: moduleCode,
    entityType: data.entity_type,
    reason: data.reason,
    metadata,
    before,
    after,
  };
}
