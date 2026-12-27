import "server-only";

import { createHash } from "node:crypto";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { rewriteLegacyAcademicPath } from "@/lib/modules/paths";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  MANDATORY_IN_APP_CATEGORIES,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABELS,
  isNotificationsEnabled,
  isNotificationsPilotTestScopeOnly,
  isSafeRelativeAppPath,
  isWebPushEnabled,
  type NotificationCategory,
  type NotificationPriority,
} from "@/lib/notifications/v1-config";
import { sanitizeNotificationText } from "@/server/services/notifications/sanitize-notification-text";
import { enrichNewLeadNotificationBodies } from "@/server/services/notifications/enrich-new-lead-bodies";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { isMissingCrmRpcError } from "@/server/services/admissions/crm-events";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient, isServiceRoleConfigured } from "@/server/db/service-role-client";
import { canAccessAssignedApplication } from "@/server/services/admissions/application-access";
import { applyLeadReadAccess, loadServiceLeadReadAccess } from "@/server/services/admissions/lead-read-access";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { broadcastUserRealtimeSignal } from "@/server/services/notifications/service";
import { isValidPushEndpointUrl } from "@/server/services/notifications/web-push-crypto";
import {
  parseNotificationDateOnly,
  parseNotificationDatePreset,
  parseNotificationSourceCode,
  resolveNotificationDateRange,
} from "@/lib/notifications/notification-filters";
import { ADMISSION_LEAD_SOURCES, admissionLeadSourceLabel } from "@/types/admissions";
import type {
  NotificationCategoryV1,
  NotificationDatePreset,
  NotificationItemV1,
  NotificationPreferenceRow,
  NotificationSourceOption,
  PaginatedNotificationsResult,
  PushDeviceItem,
} from "@/types/notifications";

const SAFE_DEVICE_ID_RE = /^[a-zA-Z0-9._:-]{8,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function decodeBase64UrlLength(raw: string): number {
  const normalized = raw.trim().replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64").length;
}

type UsersDataClassRow = { data_class?: string | null } | null;

/**
 * Enforces Stage 3A TEST-scope-only pilot access for user-facing notification UI/APIs.
 * When `ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY` is active (the fail-closed default),
 * only verified `data_class === 'TEST'` users are allowed to read/mutate notifications
 * or obtain a Realtime notification token. Fails closed on missing/unknown data_class.
 */
export async function isUserNotificationPilotEligible(
  supabase: unknown,
  userId: string,
  institutionId: string,
  knownDataClass?: string | null,
): Promise<boolean> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return false;
  }
  if (!isNotificationsPilotTestScopeOnly()) {
    return true;
  }
  // Reuse verified users.data_class already loaded by requireActiveUser() to avoid
  // an extra users round-trip on every notification and realtime-token request.
  if (typeof knownDataClass === "string" && knownDataClass.trim().length > 0) {
    return knownDataClass.trim().toUpperCase() === "TEST";
  }
  try {
    const client = supabase as {
      from: (table: string) => {
        select: (cols: string) => {
          eq: (col: string, val: unknown) => {
            eq: (col: string, val: unknown) => {
              maybeSingle: () => Promise<{ data: UsersDataClassRow; error: unknown }>;
            };
          };
        };
      };
    };
    const { data, error } = await client
      .from("users")
      .select("data_class")
      .eq("id", userId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (error || !data) {
      return false;
    }
    return String(data.data_class ?? "").trim().toUpperCase() === "TEST";
  } catch {
    return false;
  }
}

export async function isNotificationsEnabledForCurrentUser(
  options: { throwAuthErrors?: boolean } = {},
): Promise<boolean> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return false;
  }
  if (!isNotificationsPilotTestScopeOnly()) {
    return true;
  }
  try {
    const session = await requireActiveUser();
    const supabase = await createAuthenticatedServerClient();
    return await isUserNotificationPilotEligible(
      supabase,
      session.user.id,
      session.user.institution_id,
      session.dataClass,
    );
  } catch (error) {
    if (
      options.throwAuthErrors &&
      error instanceof AppError &&
      (error.code === "UNAUTHENTICATED" || error.code === "FORBIDDEN")
    ) {
      throw error;
    }
    return false;
  }
}

type NotificationDbRow = {
  id: string;
  title: string;
  body_text: string;
  cta_path: string | null;
  importance: string | null;
  event_type: string | null;
  category: string | null;
  priority: string | null;
  target_type: string | null;
  target_id: string | null;
  read_at: string | null;
  created_at: string;
};

function mapNotificationRow(row: NotificationDbRow): NotificationItemV1 {
  return {
    id: String(row.id),
    title: String(row.title),
    bodyText: String(row.body_text),
    ctaPath: isSafeRelativeAppPath(row.cta_path)
      ? rewriteLegacyAcademicPath(String(row.cta_path))
      : null,
    importance: row.importance === "IMPORTANT" ? "IMPORTANT" : "NORMAL",
    eventType: row.event_type ? String(row.event_type) : null,
    category: row.category ? String(row.category) : "GENERAL",
    priority: (row.priority as NotificationPriority) ?? "NORMAL",
    targetType: row.target_type ? String(row.target_type) : null,
    targetId: row.target_id ? String(row.target_id) : null,
    readAt: row.read_at ? String(row.read_at) : null,
    createdAt: String(row.created_at),
    leadSourceCode: null,
    leadSourceLabel: null,
  };
}

/**
 * Lists all lead sources for the current user's institution, automatically
 * including newly imported and newly created sources in admission_lead_sources
 * alongside built-in ADMISSION_LEAD_SOURCES.
 */
export async function listAdmissionsNotificationSourceOptions(): Promise<NotificationSourceOption[]> {
  if (!isPublicSupabaseConfigured()) return [];
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  const { data: catalogue } = await supabase
    .from("admission_lead_sources")
    .select("code, name")
    .eq("institution_id", institutionId)
    .order("name");

  const sourceMap = new Map<string, string>();
  for (const code of ADMISSION_LEAD_SOURCES) {
    sourceMap.set(code, admissionLeadSourceLabel(code));
  }
  for (const row of (catalogue ?? []) as Array<{ code?: string | null; name?: string | null }>) {
    const normalized = String(row.code ?? "").trim().toUpperCase();
    if (!normalized) continue;
    sourceMap.set(normalized, String(row.name ?? "").trim() || admissionLeadSourceLabel(normalized));
  }

  return [...sourceMap.entries()]
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function attachLeadSourcesToNotifications(input: {
  institutionId: string;
  actorUserId: string;
  items: NotificationItemV1[];
}): Promise<NotificationItemV1[]> {
  const leadIds = Array.from(
    new Set(
      input.items
        .filter((item) => item.targetType === "ADMISSION_LEAD" && item.targetId && UUID_RE.test(item.targetId))
        .map((item) => String(item.targetId)),
    ),
  );
  if (leadIds.length === 0) return input.items;

  try {
    const leadAccess = isServiceRoleConfigured()
      ? await loadServiceLeadReadAccess(input.institutionId, input.actorUserId).catch(() => null)
      : null;
    if (leadAccess?.empty) return input.items;
    const client = leadAccess?.supabase ?? (await createAuthenticatedServerClient());

    let leadsQuery = client
      .from("admission_leads")
      .select("id, source, primary_source_id")
      .eq("institution_id", input.institutionId)
      .is("deleted_at", null)
      .in("id", leadIds);
    if (leadAccess) leadsQuery = applyLeadReadAccess(leadsQuery, leadAccess);

    const { data: leads } = await leadsQuery;
    const leadRows = (leads ?? []) as Array<{
      id: string;
      source?: string | null;
      primary_source_id?: string | null;
    }>;
    if (leadRows.length === 0) return input.items;

    const primarySourceIds = Array.from(
      new Set(
        leadRows
          .map((row) => (typeof row.primary_source_id === "string" ? row.primary_source_id : null))
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const sourceById = new Map<string, { code: string; name: string }>();
    if (primarySourceIds.length > 0) {
      const { data: sources } = await client
        .from("admission_lead_sources")
        .select("id, code, name")
        .eq("institution_id", input.institutionId)
        .in("id", primarySourceIds);
      for (const s of (sources ?? []) as Array<{ id: string; code?: string | null; name?: string | null }>) {
        const code = String(s.code ?? "").trim().toUpperCase();
        if (s.id && code) {
          sourceById.set(s.id, {
            code,
            name: String(s.name ?? "").trim() || admissionLeadSourceLabel(code),
          });
        }
      }
    }

    const leadSourceMap = new Map<string, { code: string; label: string }>();
    for (const lead of leadRows) {
      const primary = lead.primary_source_id ? sourceById.get(lead.primary_source_id) : null;
      const code = primary?.code || String(lead.source ?? "").trim().toUpperCase();
      if (!code) continue;
      const label = primary?.name || admissionLeadSourceLabel(code);
      leadSourceMap.set(lead.id, { code, label });
    }

    return input.items.map((item) => {
      if (item.targetType !== "ADMISSION_LEAD" || !item.targetId) return item;
      const resolved = leadSourceMap.get(item.targetId);
      if (!resolved) return item;
      return {
        ...item,
        leadSourceCode: resolved.code,
        leadSourceLabel: resolved.label,
      };
    });
  } catch {
    return input.items;
  }
}

export async function listOwnNotificationsPaginated(options: {
  filter?: "all" | "unread";
  page?: number;
  pageSize?: number;
  /** Skip exact total count for lightweight dropdown/bell loads (uses limit+1 for hasMore). */
  skipTotal?: boolean;
  datePreset?: NotificationDatePreset;
  from?: string | null;
  to?: string | null;
  source?: string | null;
} = {}): Promise<PaginatedNotificationsResult> {
  const pageSize = Math.min(Math.max(options.pageSize ?? 20, 1), 50);
  const page = Math.max(options.page ?? 1, 1);
  const skipTotal = Boolean(options.skipTotal);
  const datePreset = parseNotificationDatePreset(options.datePreset);
  const customFrom = parseNotificationDateOnly(options.from);
  const customTo = parseNotificationDateOnly(options.to);
  const sourceCode = parseNotificationSourceCode(options.source);

  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return {
      enabled: false,
      items: [],
      unreadCount: 0,
      total: 0,
      page,
      pageSize,
      hasMore: false,
    };
  }

  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  if (
    !(await isUserNotificationPilotEligible(
      supabase,
      session.user.id,
      session.user.institution_id,
      session.dataClass,
    ))
  ) {
    return {
      enabled: false,
      items: [],
      unreadCount: 0,
      total: 0,
      page,
      pageSize,
      hasMore: false,
    };
  }

  const institutionId = session.user.institution_id;
  const userId = session.user.id;
  const timeZone = datePreset === "ALL" ? null : await getInstitutionTimezone(institutionId);
  const dateRange = resolveNotificationDateRange({
    datePreset,
    from: customFrom,
    to: customTo,
    timeZone,
  });

  const from = (page - 1) * pageSize;
  const to = skipTotal ? from + pageSize : from + pageSize - 1;
  const nowIso = new Date().toISOString();
  const notExpiredFilter = `expires_at.is.null,expires_at.gt.${nowIso}`;

  // Source-filtered path: match notifications whose associated ADMISSION_LEAD has the selected source
  // (via primary_source_id catalogue code or legacy admission_leads.source). Notifications without an
  // associated lead are cleanly excluded when a specific source filter is active.
  if (sourceCode) {
    const leadAccess = isServiceRoleConfigured()
      ? await loadServiceLeadReadAccess(institutionId, userId).catch(() => null)
      : null;
    if (leadAccess?.empty) {
      return {
        enabled: true,
        items: [],
        unreadCount: 0,
        total: 0,
        page,
        pageSize,
        hasMore: false,
      };
    }
    const leadClient = leadAccess?.supabase ?? supabase;

    // Resolve any admission_lead_sources rows matching this sourceCode (handles newly created/imported sources).
    const { data: matchingSourceRows } = await leadClient
      .from("admission_lead_sources")
      .select("id, code, name")
      .eq("institution_id", institutionId)
      .ilike("code", sourceCode);
    const matchingSourceIds = (matchingSourceRows ?? [])
      .map((row) => String((row as { id?: string }).id ?? ""))
      .filter((id) => UUID_RE.test(id));
    const matchedSourceLabel =
      (matchingSourceRows ?? [])
        .map((row) => String((row as { name?: string | null }).name ?? "").trim())
        .find(Boolean) || admissionLeadSourceLabel(sourceCode);

    // Fetch user's candidate lead-targeted notifications within the active date window.
    const CANDIDATE_CHUNK = 1000;
    const MAX_CANDIDATES = 10000;
    const candidates: Array<{ id: string; target_id: string; read_at: string | null }> = [];
    for (let offset = 0; offset < MAX_CANDIDATES; offset += CANDIDATE_CHUNK) {
      let candQuery = supabase
        .from("notifications")
        .select("id, target_id, read_at")
        .eq("user_id", userId)
        .eq("institution_id", institutionId)
        .eq("target_type", "ADMISSION_LEAD")
        .not("target_id", "is", null)
        .or(notExpiredFilter)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + CANDIDATE_CHUNK - 1);
      if (dateRange.fromIso) candQuery = candQuery.gte("created_at", dateRange.fromIso);
      if (dateRange.toIso) candQuery = candQuery.lte("created_at", dateRange.toIso);
      const { data: candRows, error: candError } = await candQuery;
      if (candError) {
        logger.error("Failed to filter own notifications by source", { code: candError.code ?? "UNKNOWN" });
        throw new AppError("INTERNAL_ERROR");
      }
      const batch = (candRows ?? []) as Array<{ id: string; target_id: string; read_at: string | null }>;
      candidates.push(...batch);
      if (batch.length < CANDIDATE_CHUNK) break;
    }

    const distinctLeadIds = Array.from(
      new Set(candidates.map((c) => c.target_id).filter((id) => UUID_RE.test(id))),
    );
    const matchedLeadIds = new Set<string>();
    const LEAD_CHUNK = 200;
    for (let i = 0; i < distinctLeadIds.length; i += LEAD_CHUNK) {
      const slice = distinctLeadIds.slice(i, i + LEAD_CHUNK);
      let leadQuery = leadClient
        .from("admission_leads")
        .select("id, source, primary_source_id")
        .eq("institution_id", institutionId)
        .is("deleted_at", null)
        .in("id", slice);
      if (leadAccess) leadQuery = applyLeadReadAccess(leadQuery, leadAccess);
      const { data: leadRows, error: leadErr } = await leadQuery;
      if (leadErr) {
        logger.error("Failed to resolve lead sources for notifications", { code: leadErr.code ?? "UNKNOWN" });
        throw new AppError("INTERNAL_ERROR");
      }
      for (const lead of (leadRows ?? []) as Array<{
        id: string;
        source?: string | null;
        primary_source_id?: string | null;
      }>) {
        const matchesPrimary =
          Boolean(lead.primary_source_id) && matchingSourceIds.includes(String(lead.primary_source_id));
        const matchesLegacy = String(lead.source ?? "").trim().toUpperCase() === sourceCode;
        if (matchesPrimary || matchesLegacy) {
          matchedLeadIds.add(lead.id);
        }
      }
    }

    const allMatching = candidates.filter((c) => matchedLeadIds.has(c.target_id));
    const unreadCount = allMatching.filter((c) => !c.read_at).length;
    const filteredMatching =
      options.filter === "unread" ? allMatching.filter((c) => !c.read_at) : allMatching;
    const total = filteredMatching.length;
    const pageSlice = filteredMatching.slice(from, from + pageSize);
    const hasMore = from + pageSlice.length < total;

    if (pageSlice.length === 0) {
      return {
        enabled: true,
        items: [],
        unreadCount,
        total,
        page,
        pageSize,
        hasMore: false,
      };
    }

    const pageIds = pageSlice.map((c) => c.id);
    const { data: fullRows, error: fullErr } = await supabase
      .from("notifications")
      .select(
        "id, title, body_text, cta_path, importance, event_type, category, priority, target_type, target_id, read_at, created_at",
      )
      .eq("user_id", userId)
      .eq("institution_id", institutionId)
      .in("id", pageIds);
    if (fullErr) {
      logger.error("Failed to hydrate source-filtered notifications", { code: fullErr.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }

    const byId = new Map<string, NotificationDbRow>();
    for (const row of (fullRows ?? []) as NotificationDbRow[]) {
      byId.set(String(row.id), row);
    }
    const orderedMapped: NotificationItemV1[] = pageIds
      .map((id) => byId.get(id))
      .filter((row): row is NotificationDbRow => Boolean(row))
      .map((row) => ({
        ...mapNotificationRow(row),
        leadSourceCode: sourceCode,
        leadSourceLabel: matchedSourceLabel,
      }));

    const items = await enrichNewLeadNotificationBodies(institutionId, orderedMapped);
    return {
      enabled: true,
      items,
      unreadCount,
      total,
      page,
      pageSize,
      hasMore,
    };
  }

  let listQuery = supabase
    .from("notifications")
    .select(
      "id, title, body_text, cta_path, importance, event_type, category, priority, target_type, target_id, read_at, created_at",
      skipTotal ? undefined : { count: "exact" },
    )
    .eq("user_id", userId)
    .eq("institution_id", institutionId)
    .or(notExpiredFilter)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);

  if (options.filter === "unread") {
    listQuery = listQuery.is("read_at", null);
  }
  if (dateRange.fromIso) listQuery = listQuery.gte("created_at", dateRange.fromIso);
  if (dateRange.toIso) listQuery = listQuery.lte("created_at", dateRange.toIso);

  const [listRes, unreadCount] = await Promise.all([
    listQuery,
    countOwnUnreadNotificationsExact({
      supabase,
      userId,
      institutionId,
      nowIso,
      fromIso: dateRange.fromIso,
      toIso: dateRange.toIso,
    }),
  ]);

  if (listRes.error) {
    logger.error("Failed to list own notifications", {
      code: listRes.error?.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const rawRows = (listRes.data ?? []) as NotificationDbRow[];
  const hasMore = skipTotal
    ? rawRows.length > pageSize
    : from + rawRows.length < (listRes.count ?? 0);
  const pageRows = skipTotal ? rawRows.slice(0, pageSize) : rawRows;
  const total = skipTotal ? from + pageRows.length + (hasMore ? 1 : 0) : (listRes.count ?? 0);
  const mapped: NotificationItemV1[] = pageRows.map(mapNotificationRow);

  const [enrichedBodies, withLeadSources] = await Promise.all([
    enrichNewLeadNotificationBodies(institutionId, mapped),
    skipTotal
      ? Promise.resolve(mapped)
      : attachLeadSourcesToNotifications({
          institutionId,
          actorUserId: userId,
          items: mapped,
        }),
  ]);
  const items = enrichedBodies.map((item, idx) => ({
    ...item,
    leadSourceCode: withLeadSources[idx]?.leadSourceCode ?? null,
    leadSourceLabel: withLeadSources[idx]?.leadSourceLabel ?? null,
  }));

  return {
    enabled: true,
    items,
    unreadCount,
    total,
    page,
    pageSize,
    hasMore,
  };
}

type UnreadCountClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

/**
 * Exact unread badge count with expiration split into two index-friendly
 * predicates. Avoids `expires_at IS NULL OR expires_at > now()`, which forced
 * Production onto the weaker unread index.
 */
async function countOwnUnreadNotificationsExact(input: {
  supabase: UnreadCountClient;
  userId: string;
  institutionId: string;
  nowIso: string;
  fromIso?: string | null;
  toIso?: string | null;
}): Promise<number> {
  if (typeof input.supabase.rpc === "function") {
    const { data, error } = await input.supabase.rpc("notifications_count_own_unread", {
      p_from: input.fromIso ?? null,
      p_to: input.toIso ?? null,
      p_now: input.nowIso,
    });
    if (!error && data != null && Number.isFinite(Number(data))) {
      return Number(data);
    }
    if (error && !isMissingCrmRpcError(error)) {
      logger.error("Failed to count unread notifications", {
        code: error.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }
  }

  const applyWindow = <T extends { gte: (column: string, value: string) => T; lte: (column: string, value: string) => T }>(
    query: T,
  ): T => {
    let next = query;
    if (input.fromIso) next = next.gte("created_at", input.fromIso);
    if (input.toIso) next = next.lte("created_at", input.toIso);
    return next;
  };

  const neverExpires = applyWindow(
    input.supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", input.userId)
      .eq("institution_id", input.institutionId)
      .is("read_at", null)
      .is("expires_at", null),
  );
  const stillValid = applyWindow(
    input.supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", input.userId)
      .eq("institution_id", input.institutionId)
      .is("read_at", null)
      .gt("expires_at", input.nowIso),
  );

  const [openEnded, expiring] = await Promise.all([neverExpires, stillValid]);
  if (openEnded.error || expiring.error) {
    logger.error("Failed to count unread notifications", {
      code: openEnded.error?.code ?? expiring.error?.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  return (openEnded.count ?? 0) + (expiring.count ?? 0);
}

/** Badge-only count. Does not load notification rows or run a second list count. */
export async function countOwnUnreadNotifications(): Promise<{
  enabled: boolean;
  unreadCount: number;
}> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return { enabled: false, unreadCount: 0 };
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  if (
    !(await isUserNotificationPilotEligible(
      supabase,
      session.user.id,
      session.user.institution_id,
      session.dataClass,
    ))
  ) {
    return { enabled: false, unreadCount: 0 };
  }
  const unreadCount = await countOwnUnreadNotificationsExact({
    supabase,
    userId: session.user.id,
    institutionId: session.user.institution_id,
    nowIso: new Date().toISOString(),
  });
  return { enabled: true, unreadCount };
}

export async function markOwnNotificationReadV1(id: string): Promise<boolean> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return false;
  }
  if (!UUID_RE.test(id)) {
    throw new AppError("VALIDATION_ERROR", "Invalid notification identifier.");
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  if (
    !(await isUserNotificationPilotEligible(supabase, session.user.id, session.user.institution_id))
  ) {
    return false;
  }
  const { data, error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .is("read_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (data) {
    void broadcastUserRealtimeSignal(createServiceRoleClient(), {
      institutionId: session.user.institution_id,
      userId: session.user.id,
      event: "notification.read",
      payload: { id },
    });
  }
  return Boolean(data);
}

export async function markAllOwnNotificationsReadV1(): Promise<void> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return;
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  if (
    !(await isUserNotificationPilotEligible(supabase, session.user.id, session.user.institution_id))
  ) {
    return;
  }
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: nowIso })
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .is("read_at", null);

  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  void broadcastUserRealtimeSignal(createServiceRoleClient(), {
    institutionId: session.user.institution_id,
    userId: session.user.id,
    event: "notification.read",
    payload: { all: true },
  });
}

/**
 * Re-validates the recipient's current authorization against the live target
 * record before navigating from an older notification or push click.
 */
export async function resolveAuthorizedNotificationTarget(notificationId: string): Promise<{
  allowed: boolean;
  targetPath: string;
}> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return { allowed: false, targetPath: "/admissions/dashboard" };
  }
  if (!UUID_RE.test(notificationId)) {
    return { allowed: false, targetPath: "/admissions/notifications?notice=unavailable" };
  }

  let ctx: Awaited<ReturnType<typeof requireAdmissionsUser>> | null = null;
  let session: Awaited<ReturnType<typeof requireActiveUser>>;
  try {
    ctx = await requireAdmissionsUser();
    session = ctx.session;
  } catch (err) {
    if (err instanceof AppError && err.code === "FORBIDDEN") {
      session = await requireActiveUser();
    } else {
      throw err;
    }
  }

  const supabase = await createAuthenticatedServerClient();
  if (
    !(await isUserNotificationPilotEligible(
      supabase,
      session.user.id,
      session.user.institution_id,
      session.dataClass,
    ))
  ) {
    return { allowed: false, targetPath: "/admissions/dashboard" };
  }
  const { data: notif, error } = await supabase
    .from("notifications")
    .select("id, cta_path, target_type, target_id, event_type, read_at, expires_at")
    .eq("id", notificationId)
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();

  if (error || !notif) {
    return { allowed: false, targetPath: "/admissions/notifications?notice=unavailable" };
  }
  if (notif.expires_at && Date.parse(String(notif.expires_at)) <= Date.now()) {
    return { allowed: false, targetPath: "/admissions/notifications?notice=unavailable" };
  }

  if (!notif.read_at) {
    await markOwnNotificationReadV1(notificationId).catch(() => false);
  }

  const rawSafeCta = isSafeRelativeAppPath(notif.cta_path)
    ? rewriteLegacyAcademicPath(String(notif.cta_path))
    : null;
  if (rawSafeCta && rawSafeCta.startsWith("/academics")) {
    return { allowed: true, targetPath: rawSafeCta };
  }
  if (!ctx) {
    throw new AppError("FORBIDDEN");
  }

  const fallback = "/admissions/notifications?notice=access-changed";
  const targetType = notif.target_type ? String(notif.target_type) : null;
  const targetId = notif.target_id ? String(notif.target_id) : null;
  const eventType = notif.event_type ? String(notif.event_type) : null;
  const safeCta = rawSafeCta ?? "/admissions/notifications";

  // Owner import summaries must open Lead Desk for the named leads — never the AUTOMATION ops gate.
  if (eventType === "IMPORT_LEAD_SUMMARY") {
    const importOpen = await resolveImportLeadSummaryOpenTarget({
      ctx,
      supabase,
      ctaPath: safeCta,
      targetId,
      fallback,
    });
    return importOpen;
  }

  if (targetType === "ADMISSION_LEAD" && targetId) {
    const { data: lead } = await supabase
      .from("admission_leads")
      .select("id, assigned_to_user_id, deleted_at")
      .eq("id", targetId)
      .eq("institution_id", ctx.session.user.institution_id)
      .is("deleted_at", null)
      .maybeSingle();

    if (!lead) return { allowed: false, targetPath: fallback };
    // Non-lead-ops readers (including counsellors) must fail closed on leads not assigned to them (aligned with PR #342).
    if (
      (ctx.admissionsRole === "COUNSELLOR" || !ctx.canManageLeadOps) &&
      String(lead.assigned_to_user_id ?? "") !== ctx.session.user.id
    ) {
      return { allowed: false, targetPath: fallback };
    }
  } else if (targetType === "ADMISSION_APPLICATION" && targetId) {
    const { data: app } = await supabase
      .from("admission_applications")
      .select("id, assigned_to_user_id")
      .eq("id", targetId)
      .eq("institution_id", ctx.session.user.institution_id)
      .maybeSingle();
    if (!app) return { allowed: false, targetPath: fallback };

    const assignedTo = (app as { assigned_to_user_id?: string | null }).assigned_to_user_id ?? null;
    if (!canAccessAssignedApplication(ctx, assignedTo)) {
      return { allowed: false, targetPath: fallback };
    }
  } else if (targetType === "ADMISSION_INTERVIEW" && targetId) {
    const { data: interview } = await supabase
      .from("admission_interviews")
      .select("id")
      .eq("id", targetId)
      .eq("institution_id", ctx.session.user.institution_id)
      .maybeSingle();
    if (!interview) return { allowed: false, targetPath: fallback };
  } else if (
    targetType === "EMAIL_CENTER" ||
    targetType === "WHATSAPP_OPS" ||
    targetType === "INTEGRATIONS" ||
    targetType === "AUTOMATION"
  ) {
    if (!ctx.canManageLeadOps && !ctx.canManageSetup && !ctx.canManageTeam) {
      return { allowed: false, targetPath: fallback };
    }
  }

  return { allowed: true, targetPath: safeCta };
}

function parseLeadIdsFromDeskCta(ctaPath: string): string[] {
  try {
    const url = new URL(ctaPath, "https://issm.local");
    if (!url.pathname.startsWith("/admissions/leads")) return [];
    const raw = url.searchParams.get("ids") ?? "";
    return raw
      .split(",")
      .map((value) => value.trim())
      .filter((value) => UUID_RE.test(value));
  } catch {
    return [];
  }
}

async function recoverImportSummaryLeadIdsForOwner(input: {
  institutionId: string;
  batchId: string;
  ownerUserId: string;
}): Promise<string[]> {
  try {
    const service = createServiceRoleClient();
    const { data: rows } = await service
      .from("admission_lead_import_rows")
      .select("status, created_lead_id")
      .eq("batch_id", input.batchId)
      .eq("institution_id", input.institutionId)
      .in("status", ["ACCEPTED", "SKIPPED", "DUPLICATE"]);

    const candidateIds = Array.from(
      new Set(
        (rows ?? [])
          .map((row) => (row.created_lead_id ? String(row.created_lead_id) : ""))
          .filter((id) => UUID_RE.test(id)),
      ),
    );
    if (candidateIds.length === 0) return [];

    const owned: string[] = [];
    const CHUNK = 200;
    for (let i = 0; i < candidateIds.length; i += CHUNK) {
      const slice = candidateIds.slice(i, i + CHUNK);
      const { data: leads } = await service
        .from("admission_leads")
        .select("id")
        .eq("institution_id", input.institutionId)
        .eq("assigned_to_user_id", input.ownerUserId)
        .is("deleted_at", null)
        .in("id", slice);
      for (const lead of leads ?? []) {
        if (lead.id) owned.push(String(lead.id));
      }
    }
    return Array.from(new Set(owned));
  } catch {
    return [];
  }
}

async function filterLeadIdsAssignedToUser(input: {
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
  institutionId: string;
  userId: string;
  leadIds: string[];
}): Promise<string[]> {
  if (input.leadIds.length === 0) return [];
  const owned: string[] = [];
  const CHUNK = 200;
  for (let i = 0; i < input.leadIds.length; i += CHUNK) {
    const slice = input.leadIds.slice(i, i + CHUNK);
    const { data: leads } = await input.supabase
      .from("admission_leads")
      .select("id")
      .eq("institution_id", input.institutionId)
      .eq("assigned_to_user_id", input.userId)
      .is("deleted_at", null)
      .in("id", slice);
    for (const lead of leads ?? []) {
      if (lead.id) owned.push(String(lead.id));
    }
  }
  return Array.from(new Set(owned));
}

async function resolveImportLeadSummaryOpenTarget(input: {
  ctx: Awaited<ReturnType<typeof requireAdmissionsUser>>;
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
  ctaPath: string;
  targetId: string | null;
  fallback: string;
}): Promise<{ allowed: boolean; targetPath: string }> {
  const { buildImportOwnerLeadDeskCta } = await import(
    "@/server/services/notifications/lead-operational-notifications"
  );
  const isOps =
    input.ctx.canManageLeadOps || input.ctx.canManageSetup || input.ctx.canManageTeam;

  // Admin summary → import batch detail (ops only).
  if (input.ctaPath.startsWith("/admissions/imports/")) {
    if (!isOps) return { allowed: false, targetPath: input.fallback };
    return { allowed: true, targetPath: input.ctaPath };
  }

  let leadIds = parseLeadIdsFromDeskCta(input.ctaPath);

  // Legacy owner rows used AUTOMATION + bare /admissions/leads + batch target_id.
  if (
    leadIds.length === 0 &&
    input.targetId &&
    UUID_RE.test(input.targetId) &&
    (input.ctaPath === "/admissions/leads" || input.ctaPath.startsWith("/admissions/leads?"))
  ) {
    leadIds = await recoverImportSummaryLeadIdsForOwner({
      institutionId: input.ctx.session.user.institution_id,
      batchId: input.targetId,
      ownerUserId: input.ctx.session.user.id,
    });
  }

  if (leadIds.length === 0) {
    // No recoverable leads — still allow Lead Desk MY for owner CTAs that already point there.
    if (
      (input.ctaPath === "/admissions/leads" || input.ctaPath.startsWith("/admissions/leads?")) &&
      (isOps || input.ctx.canManageLeads)
    ) {
      return {
        allowed: true,
        targetPath: "/admissions/leads?queue=MY&createdPreset=ALL",
      };
    }
    return { allowed: false, targetPath: input.fallback };
  }

  if (!isOps) {
    leadIds = await filterLeadIdsAssignedToUser({
      supabase: input.supabase,
      institutionId: input.ctx.session.user.institution_id,
      userId: input.ctx.session.user.id,
      leadIds,
    });
    if (leadIds.length === 0) {
      return { allowed: false, targetPath: input.fallback };
    }
  }

  return { allowed: true, targetPath: buildImportOwnerLeadDeskCta(leadIds) };
}

export async function listOwnNotificationPreferences(): Promise<NotificationPreferenceRow[]> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return [];
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  if (
    !(await isUserNotificationPilotEligible(supabase, session.user.id, session.user.institution_id))
  ) {
    return [];
  }
  const { data, error } = await supabase
    .from("notification_preferences")
    .select("category, in_app_enabled, push_enabled, non_critical_enabled")
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id);

  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }

  const byCategory = new Map<
    string,
    { inApp: boolean; push: boolean; nonCritical: boolean }
  >();
  for (const row of data ?? []) {
    byCategory.set(String(row.category), {
      inApp: row.in_app_enabled !== false,
      push: row.push_enabled !== false,
      nonCritical: row.non_critical_enabled !== false,
    });
  }

  return NOTIFICATION_CATEGORIES.map((category) => {
    const stored = byCategory.get(category);
    const mandatoryInApp = MANDATORY_IN_APP_CATEGORIES.has(category);
    return {
      category: category as NotificationCategoryV1,
      label: NOTIFICATION_CATEGORY_LABELS[category],
      mandatoryInApp,
      inAppEnabled: mandatoryInApp ? true : (stored?.inApp ?? true),
      pushEnabled: stored?.push ?? true,
      nonCriticalEnabled: stored?.nonCritical ?? true,
    };
  });
}

export async function upsertOwnNotificationPreferences(
  updates: Array<{
    category: NotificationCategory;
    inAppEnabled: boolean;
    pushEnabled: boolean;
    nonCriticalEnabled: boolean;
  }>,
): Promise<NotificationPreferenceRow[]> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    throw new AppError("FORBIDDEN", "Notifications are currently disabled.");
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  if (
    !(await isUserNotificationPilotEligible(supabase, session.user.id, session.user.institution_id))
  ) {
    throw new AppError("FORBIDDEN", "Notifications are currently disabled.");
  }

  const validSet = new Set<string>(NOTIFICATION_CATEGORIES);
  const rows = updates
    .filter((item) => validSet.has(item.category))
    .map((item) => ({
      institution_id: session.user.institution_id,
      user_id: session.user.id,
      category: item.category,
      in_app_enabled: MANDATORY_IN_APP_CATEGORIES.has(item.category)
        ? true
        : Boolean(item.inAppEnabled),
      push_enabled: Boolean(item.pushEnabled),
      non_critical_enabled: Boolean(item.nonCriticalEnabled),
    }));

  if (rows.length > 0) {
    const { error } = await supabase
      .from("notification_preferences")
      .upsert(rows, { onConflict: "institution_id,user_id,category" });
    if (error) {
      logger.error("Failed to save notification preferences", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
  }

  return listOwnNotificationPreferences();
}

export async function listOwnPushDevices(): Promise<PushDeviceItem[]> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return [];
  }
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  if (
    !(await isUserNotificationPilotEligible(supabase, session.user.id, session.user.institution_id))
  ) {
    return [];
  }
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select(
      "id, device_id, device_label, platform, user_agent_summary, enabled, failure_count, last_error_code, created_at, last_seen_at, disabled_at, disabled_reason",
    )
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .order("last_seen_at", { ascending: false });

  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }

  return (data ?? []).map((row) => ({
    id: String(row.id),
    deviceId: String(row.device_id),
    deviceLabel: String(row.device_label),
    platform: (row.platform as PushDeviceItem["platform"]) ?? "WEB",
    userAgentSummary: row.user_agent_summary ? String(row.user_agent_summary) : null,
    enabled: Boolean(row.enabled),
    failureCount: Number(row.failure_count ?? 0),
    lastErrorCode: row.last_error_code ? String(row.last_error_code) : null,
    createdAt: String(row.created_at),
    lastSeenAt: String(row.last_seen_at),
    disabledAt: row.disabled_at ? String(row.disabled_at) : null,
    disabledReason: row.disabled_reason ? String(row.disabled_reason) : null,
  }));
}

export async function registerOwnPushSubscription(input: {
  deviceId: string;
  deviceLabel: string;
  platform: "DESKTOP_WEB" | "ANDROID_WEB" | "IOS_PWA" | "WEB" | "OTHER";
  userAgentSummary?: string | null;
  endpoint: string;
  p256dh: string;
  authSecret: string;
}): Promise<PushDeviceItem> {
  if (!isWebPushEnabled() || !isPublicSupabaseConfigured()) {
    throw new AppError("FORBIDDEN", "Web push notifications are currently disabled.");
  }
  const session = await requireActiveUser();

  const deviceId = input.deviceId.trim();
  if (!SAFE_DEVICE_ID_RE.test(deviceId)) {
    throw new AppError("VALIDATION_ERROR", "Invalid device identifier.");
  }
  if (!isValidPushEndpointUrl(input.endpoint)) {
    throw new AppError("VALIDATION_ERROR", "Invalid push endpoint URL.");
  }
  if (decodeBase64UrlLength(input.p256dh) !== 65 || decodeBase64UrlLength(input.authSecret) !== 16) {
    throw new AppError("VALIDATION_ERROR", "Invalid Web Push subscription keys.");
  }

  const endpointHash = createHash("sha256").update(input.endpoint).digest("hex");
  const deviceLabel = sanitizeNotificationText(input.deviceLabel || "Browser", 60);
  const userAgentSummary = input.userAgentSummary
    ? sanitizeNotificationText(input.userAgentSummary, 140)
    : null;
  const nowIso = new Date().toISOString();

  // Server-only client prevents any cross-user endpoint collision on shared browsers:
  // remove stale ownership of this exact browser endpoint before binding to current user.
  const service = createServiceRoleClient();
  if (
    !(await isUserNotificationPilotEligible(service, session.user.id, session.user.institution_id))
  ) {
    throw new AppError("FORBIDDEN", "Notifications are currently disabled.");
  }
  await service
    .from("push_subscriptions")
    .delete()
    .eq("endpoint_hash", endpointHash)
    .neq("user_id", session.user.id);

  const { data, error } = await service
    .from("push_subscriptions")
    .upsert(
      {
        institution_id: session.user.institution_id,
        user_id: session.user.id,
        device_id: deviceId,
        device_label: deviceLabel,
        platform: input.platform,
        user_agent_summary: userAgentSummary,
        endpoint: input.endpoint,
        endpoint_hash: endpointHash,
        p256dh: input.p256dh.trim(),
        auth_secret: input.authSecret.trim(),
        enabled: true,
        failure_count: 0,
        last_error_code: null,
        last_seen_at: nowIso,
        disabled_at: null,
        disabled_reason: null,
      },
      { onConflict: "user_id,device_id" },
    )
    .select(
      "id, device_id, device_label, platform, user_agent_summary, enabled, failure_count, last_error_code, created_at, last_seen_at, disabled_at, disabled_reason",
    )
    .single();

  if (error || !data) {
    logger.error("Push subscription upsert failed", { code: error?.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  return {
    id: String(data.id),
    deviceId: String(data.device_id),
    deviceLabel: String(data.device_label),
    platform: (data.platform as PushDeviceItem["platform"]) ?? "WEB",
    userAgentSummary: data.user_agent_summary ? String(data.user_agent_summary) : null,
    enabled: Boolean(data.enabled),
    failureCount: Number(data.failure_count ?? 0),
    lastErrorCode: data.last_error_code ? String(data.last_error_code) : null,
    createdAt: String(data.created_at),
    lastSeenAt: String(data.last_seen_at),
    disabledAt: data.disabled_at ? String(data.disabled_at) : null,
    disabledReason: data.disabled_reason ? String(data.disabled_reason) : null,
  };
}

export async function toggleOwnPushDevice(input: {
  deviceId: string;
  enabled: boolean;
}): Promise<void> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    throw new AppError("FORBIDDEN", "Notifications are currently disabled.");
  }
  const session = await requireActiveUser();
  const deviceId = input.deviceId.trim();
  if (!SAFE_DEVICE_ID_RE.test(deviceId)) {
    throw new AppError("VALIDATION_ERROR", "Invalid device identifier.");
  }
  const service = createServiceRoleClient();
  if (
    !(await isUserNotificationPilotEligible(service, session.user.id, session.user.institution_id))
  ) {
    throw new AppError("FORBIDDEN", "Notifications are currently disabled.");
  }
  const nowIso = new Date().toISOString();
  const { error } = await service
    .from("push_subscriptions")
    .update(
      input.enabled
        ? {
            enabled: true,
            disabled_at: null,
            disabled_reason: null,
            last_seen_at: nowIso,
          }
        : {
            enabled: false,
            disabled_at: nowIso,
            disabled_reason: "USER_DISABLED",
          },
    )
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .eq("device_id", deviceId);

  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
}

export async function deleteOwnPushDevice(deviceId: string): Promise<void> {
  if (!isNotificationsEnabled() || !isPublicSupabaseConfigured()) {
    return;
  }
  const session = await requireActiveUser();
  const trimmed = deviceId.trim();
  if (!SAFE_DEVICE_ID_RE.test(trimmed)) {
    throw new AppError("VALIDATION_ERROR", "Invalid device identifier.");
  }
  const supabase = await createAuthenticatedServerClient();
  if (
    !(await isUserNotificationPilotEligible(supabase, session.user.id, session.user.institution_id))
  ) {
    return;
  }
  const { error } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .eq("device_id", trimmed);

  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
}

export async function revokePushDeviceOnLogout(deviceId: string | null | undefined): Promise<void> {
  if (!isPublicSupabaseConfigured() || !deviceId) return;
  const trimmed = deviceId.trim();
  if (!SAFE_DEVICE_ID_RE.test(trimmed)) return;

  try {
    const session = await requireActiveUser();
    const service = createServiceRoleClient();
    await service
      .from("push_subscriptions")
      .update({
        enabled: false,
        disabled_at: new Date().toISOString(),
        disabled_reason: "LOGOUT",
      })
      .eq("user_id", session.user.id)
      .eq("institution_id", session.user.institution_id)
      .eq("device_id", trimmed);
  } catch {
    // Session may already be expired; logout continues cleanly.
  }
}

export async function revokeAllPushDevicesForUser(
  userId: string,
  institutionId: string,
): Promise<void> {
  if (!isPublicSupabaseConfigured() || !UUID_RE.test(userId) || !UUID_RE.test(institutionId)) {
    return;
  }
  try {
    const service = createServiceRoleClient();
    await service
      .from("push_subscriptions")
      .update({
        enabled: false,
        disabled_at: new Date().toISOString(),
        disabled_reason: "LOGOUT_ALL",
      })
      .eq("user_id", userId)
      .eq("institution_id", institutionId)
      .is("disabled_at", null);
  } catch {
    // Best-effort revocation during global sign-out.
  }
}
