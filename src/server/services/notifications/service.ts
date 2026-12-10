import "server-only";

import { logger } from "@/lib/logger/logger";
import {
  DEFAULT_NOTIFICATION_TTL_DAYS,
  MANDATORY_IN_APP_CATEGORIES,
  categoryForEventType,
  dbEventKeyForNotificationEventType,
  defaultPriorityForEventType,
  isCriticalNotificationPriority,
  isNotificationsEnabled,
  isNotificationsPilotTestScopeOnly,
  isSafeRelativeAppPath,
  isWebPushEnabled,
  realtimeTopicForUser,
  resolveNotificationTemplate,
  safePushCopyForEvent,
  type IssmNotificationEventType,
  type NotificationCategory,
  type NotificationPriority,
  type NotificationTargetType,
} from "@/lib/notifications/v1-config";
import { sanitizeNotificationText } from "@/server/services/notifications/sanitize-notification-text";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { readVapidConfigFromEnv } from "@/server/services/notifications/web-push-crypto";

export type DispatchNotificationInput = {
  institutionId: string;
  scopeId?: string | null;
  eventType: IssmNotificationEventType;
  sourceEntityType: string;
  sourceEntityId: string;
  recipientUserIds: string[];
  title: string;
  bodyText: string;
  ctaPath: string;
  targetType: NotificationTargetType;
  targetId: string | null;
  dedupeKey?: string | null;
  actorUserId?: string | null;
  priority?: NotificationPriority;
  category?: NotificationCategory;
  metadata?: Record<string, unknown>;
  /** Require each recipient to hold active Admissions access in the institution. */
  requireAdmissionsScope?: boolean;
  /** Optional TTL in days for retention cleanup (defaults to 90 days). */
  ttlDays?: number;
};

export type DispatchNotificationResult = {
  skipped: boolean;
  reason?: string;
  eventId?: string;
  scopeId?: string | null;
  createdNotificationCount: number;
  queuedPushCount: number;
  realtimeSentCount: number;
};

type ServiceClient = ReturnType<typeof createServiceRoleClient>;
type ScopeKind = "REAL" | "TEST";
type DataClass = ScopeKind | "UNKNOWN";

type ActiveRecipientCandidate = {
  id: string;
  dataClass: DataClass;
};

type ScopeResolutionOutcome =
  | { ok: true; scopesAvailable: false; scopeId: null; scopeKind: null; recipients: string[] }
  | { ok: true; scopesAvailable: true; scopeId: string; scopeKind: ScopeKind; recipients: string[] }
  | {
      ok: false;
      reason:
        | "UNRESOLVED_SCOPE"
        | "AMBIGUOUS_SCOPE"
        | "INVALID_SCOPE"
        | "NO_ELIGIBLE_RECIPIENTS"
        | "PILOT_TEST_SCOPE_ONLY";
    };

type DbErrorLike = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
} | null | undefined;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SOURCE_ENTITY_SCOPE_TABLES: Record<string, string> = {
  ADMISSION_LEAD: "admission_leads",
  ADMISSION_APPLICATION: "admission_applications",
  ADMISSION_INTERVIEW: "admission_interviews",
  ADMISSION_ASSESSMENT: "admission_assessment_attempts",
  ADMISSION_LEAD_FOLLOWUP: "admission_lead_followups",
  ADMISSION_COMMUNICATION_JOB: "admission_communication_jobs",
  ADMISSION_DOMAIN_EVENT: "admission_domain_events",
  ADMISSION_INTEGRATION_INTAKE: "admission_integration_intake_events",
  ADMISSION_CONFIRMATION: "admission_confirmations",
  ADMISSION_OFFER: "admission_offers",
};

function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_PATTERN.test(value));
}

function normalizeDataClass(value: unknown): DataClass {
  const norm = String(value ?? "")
    .trim()
    .toUpperCase();
  if (norm === "REAL" || norm === "TEST") return norm;
  return "UNKNOWN";
}

function isPermissionDeniedError(error: DbErrorLike): boolean {
  if (!error) return false;
  const msg = String(error.message ?? "").toLowerCase();
  return error.code === "42501" || msg.includes("permission denied");
}

function isMissingScopeTableError(error: DbErrorLike): boolean {
  if (!error || isPermissionDeniedError(error)) return false;
  const msg = String(error.message ?? "").toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    msg.includes("data_scopes") ||
    msg.includes("data_scope_memberships") ||
    msg.includes("schema cache")
  );
}

function isMissingDataClassColumnError(error: DbErrorLike): boolean {
  if (!error || isPermissionDeniedError(error)) return false;
  const msg = String(error.message ?? "").toLowerCase();
  return error.code === "42703" || error.code === "PGRST204" || msg.includes("data_class");
}

function isMissingScopeColumnError(error: DbErrorLike): boolean {
  if (!error || isPermissionDeniedError(error)) return false;
  const msg = String(error.message ?? "").toLowerCase();
  return error.code === "42703" || error.code === "PGRST204" || msg.includes("scope_id");
}

const NOTIFICATION_DEDUPE_CONSTRAINTS = new Set([
  "notifications_inst_user_dedupe_uidx",
  "notifications_event_user_uidx",
]);

function isDuplicateNotificationConflictError(
  error: DbErrorLike,
  hasDedupeKey: boolean,
): boolean {
  if (!error || error.code !== "23505") return false;
  const context = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  // Primary-key or other unexpected unique constraint collisions must not be treated as dedupe no-ops.
  if (context.includes("notifications_pkey")) return false;
  const constraintMatch = context.match(/unique constraint\s+"([^"]+)"/i);
  if (constraintMatch) {
    const constraintName = constraintMatch[1] ?? "";
    if (constraintName === "notifications_event_user_uidx") return true;
    if (hasDedupeKey && NOTIFICATION_DEDUPE_CONSTRAINTS.has(constraintName)) return true;
    return false;
  }
  return hasDedupeKey;
}

type InsertedNotificationRow = {
  id: string;
  user_id: string;
  created_at: string;
};

async function insertNotificationRowsIdempotent(
  service: ServiceClient,
  rowsToInsert: Array<Record<string, unknown>>,
  eventType: IssmNotificationEventType,
  hasDedupeKey: boolean,
): Promise<{ inserted: InsertedNotificationRow[]; fatalError: boolean }> {
  const { data: createdRows, error: notifErr } = await service
    .from("notifications")
    .insert(rowsToInsert)
    .select("id, user_id, created_at");

  if (!notifErr) {
    return {
      inserted: (createdRows ?? []) as InsertedNotificationRow[],
      fatalError: false,
    };
  }

  if (!isDuplicateNotificationConflictError(notifErr, hasDedupeKey)) {
    logger.error("Notification rows insert failed", {
      code: notifErr.code,
      eventType,
    });
    return { inserted: [], fatalError: true };
  }

  if (rowsToInsert.length <= 1) {
    return { inserted: [], fatalError: false };
  }

  // Multi-recipient batch hit 23505 because at least one recipient already has this notification.
  // Retry per recipient so un-notified recipients receive their row while duplicates remain no-ops.
  const inserted: InsertedNotificationRow[] = [];
  let fatalError = false;
  for (const row of rowsToInsert) {
    const { data: singleCreated, error: singleErr } = await service
      .from("notifications")
      .insert([row])
      .select("id, user_id, created_at");

    if (!singleErr) {
      if (singleCreated && singleCreated.length > 0) {
        inserted.push(...(singleCreated as InsertedNotificationRow[]));
      }
      continue;
    }

    if (isDuplicateNotificationConflictError(singleErr, hasDedupeKey)) {
      continue;
    }

    fatalError = true;
    logger.error("Notification rows insert failed", {
      code: singleErr.code,
      eventType,
    });
  }

  return { inserted, fatalError };
}

async function resolveActiveInstitutionRecipients(
  service: ServiceClient,
  institutionId: string,
  candidateIds: string[],
  requireAdmissionsScope: boolean,
): Promise<{
  recipients: ActiveRecipientCandidate[];
  dataClassAvailable: boolean;
}> {
  const uniqueIds = [...new Set(candidateIds.filter((id) => isUuid(id)))];
  if (uniqueIds.length === 0) {
    return { recipients: [], dataClassAvailable: true };
  }

  let dataClassAvailable = true;
  let activeUsers: Array<{ id: unknown; data_class?: unknown }> | null = null;

  const withDataClass = await service
    .from("users")
    .select("id, data_class")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("id", uniqueIds);

  if (withDataClass.error && isMissingDataClassColumnError(withDataClass.error)) {
    dataClassAvailable = false;
    const legacyUsers = await service
      .from("users")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("id", uniqueIds);
    if (legacyUsers.error || !legacyUsers.data) {
      return { recipients: [], dataClassAvailable: false };
    }
    activeUsers = legacyUsers.data as Array<{ id: unknown }>;
  } else if (withDataClass.error || !withDataClass.data) {
    return { recipients: [], dataClassAvailable };
  } else {
    activeUsers = withDataClass.data as Array<{ id: unknown; data_class?: unknown }>;
  }

  if (activeUsers.length === 0) {
    return { recipients: [], dataClassAvailable };
  }

  const candidates: ActiveRecipientCandidate[] = activeUsers.map((row) => ({
    id: String(row.id),
    dataClass: normalizeDataClass(row.data_class),
  }));
  const activeUserIds = candidates.map((c) => c.id);

  if (!requireAdmissionsScope) {
    return { recipients: candidates, dataClassAvailable };
  }

  async function loadAdmissionsModuleAdmins(): Promise<Array<{ user_id: unknown }>> {
    const direct = await service
      .from("user_module_roles")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("module_code", "ADMISSIONS")
      .eq("role_code", "MODULE_ADMIN")
      .eq("status", "ACTIVE")
      .in("user_id", activeUserIds);
    if (!direct.error) {
      return (direct.data ?? []) as Array<{ user_id: unknown }>;
    }
    const joined = await service
      .from("user_module_roles")
      .select("user_id, modules!inner(code), roles!inner(code)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("user_id", activeUserIds);
    if (joined.error || !joined.data) return [];
    const matched: Array<{ user_id: unknown }> = [];
    for (const row of joined.data as Array<{
      user_id?: unknown;
      modules?: { code?: string } | Array<{ code?: string }> | null;
      roles?: { code?: string } | Array<{ code?: string }> | null;
    }>) {
      const mod = Array.isArray(row.modules) ? row.modules[0] : row.modules;
      const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      if (mod?.code === "ADMISSIONS" && role?.code === "MODULE_ADMIN" && row.user_id) {
        matched.push({ user_id: row.user_id });
      }
    }
    return matched;
  }

  const [{ data: staffRows }, moduleAdminRows, { data: globalRoleRows }] =
    await Promise.all([
      service
        .from("admissions_staff_memberships")
        .select("user_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .in("user_id", activeUserIds),
      loadAdmissionsModuleAdmins(),
      service
        .from("user_roles")
        .select("user_id, roles!inner(code)")
        .eq("status", "ACTIVE")
        .in("user_id", activeUserIds),
    ]);

  const authorized = new Set<string>();
  for (const row of staffRows ?? []) {
    authorized.add(String(row.user_id));
  }
  for (const row of moduleAdminRows ?? []) {
    authorized.add(String(row.user_id));
  }
  for (const row of globalRoleRows ?? []) {
    const roleObj = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    const code = (roleObj as { code?: string } | null)?.code;
    if (code === "GLOBAL_SUPER_ADMIN" || code === "SUPER_ADMIN") {
      authorized.add(String(row.user_id));
    }
  }

  return {
    recipients: candidates.filter((c) => authorized.has(c.id)),
    dataClassAvailable,
  };
}

async function fetchScopeRowById(
  service: ServiceClient,
  institutionId: string,
  scopeId: string,
): Promise<
  | { status: "FOUND"; id: string; kind: ScopeKind }
  | { status: "MISSING_TABLE" }
  | { status: "NOT_FOUND_OR_ERROR" }
> {
  const res = await service
    .from("data_scopes")
    .select("id, kind")
    .eq("id", scopeId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  if (res.error) {
    if (isMissingScopeTableError(res.error)) return { status: "MISSING_TABLE" };
    return { status: "NOT_FOUND_OR_ERROR" };
  }
  if (!res.data) return { status: "NOT_FOUND_OR_ERROR" };
  const kind = String((res.data as { kind?: unknown }).kind ?? "")
    .trim()
    .toUpperCase();
  if (kind !== "REAL" && kind !== "TEST") {
    return { status: "NOT_FOUND_OR_ERROR" };
  }
  return { status: "FOUND", id: String((res.data as { id: unknown }).id), kind };
}

async function lookupSourceEntityScopeId(
  service: ServiceClient,
  institutionId: string,
  sourceEntityType: string,
  sourceEntityId: string,
): Promise<{ status: "OK"; scopeId: string | null } | { status: "INVALID" }> {
  const table = SOURCE_ENTITY_SCOPE_TABLES[sourceEntityType];
  if (!table || !isUuid(sourceEntityId)) {
    return { status: "OK", scopeId: null };
  }
  const res = await service
    .from(table)
    .select("scope_id")
    .eq("id", sourceEntityId)
    .eq("institution_id", institutionId)
    .maybeSingle();

  if (res.error) {
    if (isMissingScopeColumnError(res.error)) return { status: "OK", scopeId: null };
    return { status: "INVALID" };
  }
  const rawScopeId = (res.data as { scope_id?: unknown } | null)?.scope_id;
  if (rawScopeId === null || rawScopeId === undefined || rawScopeId === "") {
    return { status: "OK", scopeId: null };
  }
  const str = String(rawScopeId).trim();
  return isUuid(str) ? { status: "OK", scopeId: str } : { status: "INVALID" };
}

async function resolveInstitutionRealScope(
  service: ServiceClient,
  institutionId: string,
): Promise<
  | { status: "FOUND"; id: string }
  | { status: "MISSING_TABLE" }
  | { status: "UNRESOLVED" | "AMBIGUOUS" }
> {
  const res = await service
    .from("data_scopes")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("kind", "REAL")
    .limit(2);

  if (res.error) {
    if (isMissingScopeTableError(res.error)) return { status: "MISSING_TABLE" };
    return { status: "UNRESOLVED" };
  }
  const rows = (res.data ?? []) as Array<{ id?: unknown }>;
  if (rows.length === 0) return { status: "UNRESOLVED" };
  if (rows.length > 1) return { status: "AMBIGUOUS" };
  const id = String(rows[0]?.id ?? "");
  return isUuid(id) ? { status: "FOUND", id } : { status: "UNRESOLVED" };
}

async function resolveActorScope(
  service: ServiceClient,
  institutionId: string,
  actorUserId: string,
): Promise<
  | { status: "FOUND"; id: string; kind: ScopeKind }
  | { status: "MISSING_TABLE" }
  | { status: "UNRESOLVED" | "AMBIGUOUS" }
> {
  const actorRes = await service
    .from("users")
    .select("id, data_class")
    .eq("id", actorUserId)
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .maybeSingle();

  if (actorRes.error) {
    if (isMissingDataClassColumnError(actorRes.error)) return { status: "MISSING_TABLE" };
    return { status: "UNRESOLVED" };
  }
  if (!actorRes.data) return { status: "UNRESOLVED" };

  const actorClass = normalizeDataClass((actorRes.data as { data_class?: unknown }).data_class);
  if (actorClass === "UNKNOWN") {
    return { status: "UNRESOLVED" };
  }
  if (actorClass === "REAL") {
    const real = await resolveInstitutionRealScope(service, institutionId);
    if (real.status !== "FOUND") return real;
    return { status: "FOUND", id: real.id, kind: "REAL" };
  }

  // TEST actor: resolve owned private TEST scope first; otherwise unique member TEST scope.
  const ownedRes = await service
    .from("data_scopes")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("kind", "TEST")
    .eq("owner_user_id", actorUserId)
    .limit(2);

  if (ownedRes.error) {
    if (isMissingScopeTableError(ownedRes.error)) return { status: "MISSING_TABLE" };
    return { status: "UNRESOLVED" };
  }
  const ownedRows = (ownedRes.data ?? []) as Array<{ id?: unknown }>;
  if (ownedRows.length > 1) return { status: "AMBIGUOUS" };
  if (ownedRows.length === 1) {
    const id = String(ownedRows[0]?.id ?? "");
    return isUuid(id) ? { status: "FOUND", id, kind: "TEST" } : { status: "UNRESOLVED" };
  }

  const membershipRes = await service
    .from("data_scope_memberships")
    .select("scope_id")
    .eq("user_id", actorUserId);
  if (membershipRes.error) {
    if (isMissingScopeTableError(membershipRes.error)) return { status: "MISSING_TABLE" };
    return { status: "UNRESOLVED" };
  }
  const candidateScopeIds = [
    ...new Set(
      ((membershipRes.data ?? []) as Array<{ scope_id?: unknown }>)
        .map((r) => String(r.scope_id ?? ""))
        .filter((id) => isUuid(id)),
    ),
  ];
  if (candidateScopeIds.length === 0) return { status: "UNRESOLVED" };

  const scopesRes = await service
    .from("data_scopes")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("kind", "TEST")
    .in("id", candidateScopeIds);
  if (scopesRes.error) return { status: "UNRESOLVED" };
  const memberScopes = (scopesRes.data ?? []) as Array<{ id?: unknown }>;
  if (memberScopes.length === 0) return { status: "UNRESOLVED" };
  if (memberScopes.length > 1) return { status: "AMBIGUOUS" };
  const id = String(memberScopes[0]?.id ?? "");
  return isUuid(id) ? { status: "FOUND", id, kind: "TEST" } : { status: "UNRESOLVED" };
}

/**
 * Resolves and strictly validates the authoritative PR #359 `scope_id` for a
 * service-role notification write, and filters recipients to active members of
 * that exact institution, `data_class`, and `data_scope_memberships`.
 *
 * Fails closed when `data_scopes` is present and scope cannot be resolved
 * unambiguously. Prevents TEST notifications from becoming NULL-scoped and
 * prevents TEST/REAL or cross-developer notification leakage.
 */
async function resolveNotificationScopeAndRecipients(
  service: ServiceClient,
  input: DispatchNotificationInput,
  candidates: ActiveRecipientCandidate[],
  dataClassAvailable: boolean,
  pilotTestScopeOnly: boolean,
): Promise<ScopeResolutionOutcome> {
  if (candidates.length === 0) {
    return { ok: false, reason: "NO_ELIGIBLE_RECIPIENTS" };
  }

  // Probe whether data_scopes is deployed in this environment.
  const scopeProbe = await service
    .from("data_scopes")
    .select("id")
    .eq("institution_id", input.institutionId)
    .limit(1);

  if (scopeProbe.error) {
    if (isMissingScopeTableError(scopeProbe.error) && !dataClassAvailable) {
      if (pilotTestScopeOnly) {
        return { ok: false, reason: "PILOT_TEST_SCOPE_ONLY" };
      }
      return {
        ok: true,
        scopesAvailable: false,
        scopeId: null,
        scopeKind: null,
        recipients: candidates.map((c) => c.id),
      };
    }
    return { ok: false, reason: "UNRESOLVED_SCOPE" };
  }

  if (!dataClassAvailable) {
    return {
      ok: false,
      reason: pilotTestScopeOnly ? "PILOT_TEST_SCOPE_ONLY" : "UNRESOLVED_SCOPE",
    };
  }

  let resolvedScopeId: string | null = null;
  let resolvedScopeKind: ScopeKind | null = null;

  // 1. Trusted caller-supplied scopeId (must still be verified in data_scopes for this institution).
  if (input.scopeId !== undefined && input.scopeId !== null && String(input.scopeId).trim() !== "") {
    if (!isUuid(input.scopeId)) {
      return { ok: false, reason: "INVALID_SCOPE" };
    }
    const fetched = await fetchScopeRowById(service, input.institutionId, input.scopeId);
    if (fetched.status === "MISSING_TABLE") {
      return { ok: false, reason: "UNRESOLVED_SCOPE" };
    }
    if (fetched.status !== "FOUND") {
      return { ok: false, reason: "UNRESOLVED_SCOPE" };
    }
    resolvedScopeId = fetched.id;
    resolvedScopeKind = fetched.kind;
    if (pilotTestScopeOnly && resolvedScopeKind !== "TEST") {
      return { ok: false, reason: "PILOT_TEST_SCOPE_ONLY" };
    }
  }

  // 2. Source entity lookup when caller did not supply scopeId.
  if (!resolvedScopeId) {
    const entityScope = await lookupSourceEntityScopeId(
      service,
      input.institutionId,
      input.sourceEntityType,
      input.sourceEntityId,
    );
    if (entityScope.status === "INVALID") {
      return { ok: false, reason: "UNRESOLVED_SCOPE" };
    }
    if (entityScope.scopeId) {
      const fetched = await fetchScopeRowById(service, input.institutionId, entityScope.scopeId);
      if (fetched.status !== "FOUND") {
        return { ok: false, reason: "UNRESOLVED_SCOPE" };
      }
      resolvedScopeId = fetched.id;
      resolvedScopeKind = fetched.kind;
      if (pilotTestScopeOnly && resolvedScopeKind !== "TEST") {
        return { ok: false, reason: "PILOT_TEST_SCOPE_ONLY" };
      }
    }
  }

  // 3. Verified actor fallback when neither explicit scopeId nor entity scope_id existed.
  if (!resolvedScopeId && input.actorUserId !== undefined && input.actorUserId !== null) {
    if (!isUuid(input.actorUserId)) {
      return { ok: false, reason: "INVALID_SCOPE" };
    }
    const actorScope = await resolveActorScope(service, input.institutionId, input.actorUserId);
    if (actorScope.status === "AMBIGUOUS") {
      return { ok: false, reason: "AMBIGUOUS_SCOPE" };
    }
    if (actorScope.status !== "FOUND") {
      return { ok: false, reason: "UNRESOLVED_SCOPE" };
    }
    resolvedScopeId = actorScope.id;
    resolvedScopeKind = actorScope.kind;
    if (pilotTestScopeOnly && resolvedScopeKind !== "TEST") {
      return { ok: false, reason: "PILOT_TEST_SCOPE_ONLY" };
    }
  }

  // 4. Unscoped system call: ONLY resolve REAL scope if EVERY eligible recipient is verified REAL.
  // Never guess a TEST scope without an explicit scopeId, scoped entity, or TEST actor.
  if (!resolvedScopeId) {
    const classes = new Set(candidates.map((c) => c.dataClass));
    if (classes.has("UNKNOWN")) {
      return { ok: false, reason: "UNRESOLVED_SCOPE" };
    }
    if (classes.size > 1) {
      return { ok: false, reason: "AMBIGUOUS_SCOPE" };
    }
    if (classes.has("TEST")) {
      return { ok: false, reason: "UNRESOLVED_SCOPE" };
    }
    if (pilotTestScopeOnly) {
      return { ok: false, reason: "PILOT_TEST_SCOPE_ONLY" };
    }
    const realScope = await resolveInstitutionRealScope(service, input.institutionId);
    if (realScope.status === "AMBIGUOUS") {
      return { ok: false, reason: "AMBIGUOUS_SCOPE" };
    }
    if (realScope.status !== "FOUND") {
      return { ok: false, reason: "UNRESOLVED_SCOPE" };
    }
    resolvedScopeId = realScope.id;
    resolvedScopeKind = "REAL";
  }

  if (!isUuid(resolvedScopeId) || (resolvedScopeKind !== "REAL" && resolvedScopeKind !== "TEST")) {
    return { ok: false, reason: "UNRESOLVED_SCOPE" };
  }

  if (pilotTestScopeOnly && resolvedScopeKind !== "TEST") {
    return { ok: false, reason: "PILOT_TEST_SCOPE_ONLY" };
  }

  // Filter recipients strictly by verified data_class + data_scope_memberships for resolvedScopeId.
  const classMatchedIds = candidates
    .filter((c) => c.dataClass === resolvedScopeKind)
    .map((c) => c.id);
  if (classMatchedIds.length === 0) {
    if (pilotTestScopeOnly) {
      const hasUnknown = candidates.some((c) => c.dataClass === "UNKNOWN");
      return { ok: false, reason: hasUnknown ? "UNRESOLVED_SCOPE" : "PILOT_TEST_SCOPE_ONLY" };
    }
    return { ok: false, reason: "NO_ELIGIBLE_RECIPIENTS" };
  }

  const membershipRes = await service
    .from("data_scope_memberships")
    .select("user_id")
    .eq("scope_id", resolvedScopeId)
    .in("user_id", classMatchedIds);

  if (membershipRes.error) {
    return { ok: false, reason: "UNRESOLVED_SCOPE" };
  }

  const memberIds = new Set(
    ((membershipRes.data ?? []) as Array<{ user_id?: unknown }>).map((r) => String(r.user_id ?? "")),
  );
  const authorizedRecipients = classMatchedIds.filter((id) => memberIds.has(id));
  if (authorizedRecipients.length === 0) {
    return { ok: false, reason: "NO_ELIGIBLE_RECIPIENTS" };
  }

  return {
    ok: true,
    scopesAvailable: true,
    scopeId: resolvedScopeId,
    scopeKind: resolvedScopeKind,
    recipients: authorizedRecipients,
  };
}

export async function broadcastUserRealtimeSignal(
  service: ServiceClient,
  input: {
    institutionId: string;
    userId: string;
    event: "notification.created" | "notification.read";
    payload: Record<string, unknown>;
  },
): Promise<boolean> {
  try {
    const topic = realtimeTopicForUser(input.institutionId, input.userId);
    const channel = service.channel(topic, { config: { private: true } });
    const result = await channel.httpSend(input.event, input.payload);
    await service.removeChannel(channel).catch(() => {});
    return Boolean(result);
  } catch {
    return false;
  }
}

/**
 * Centralized server-side notification dispatcher.
 * All ISSM notifications originate from verified server/worker events through this service.
 * Never throws on Realtime or Web Push errors so core business mutations remain reliable.
 */
export async function dispatchNotificationEvent(
  input: DispatchNotificationInput,
  options: { service?: ServiceClient } = {},
): Promise<DispatchNotificationResult> {
  if (!isNotificationsEnabled()) {
    return {
      skipped: true,
      reason: "FEATURE_DISABLED",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  const pilotTestScopeOnly = isNotificationsPilotTestScopeOnly();

  if (!isUuid(input.institutionId) || !isUuid(input.sourceEntityId)) {
    return {
      skipped: true,
      reason: "INVALID_SCOPE",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  const service = options.service ?? createServiceRoleClient();
  const activeResult = await resolveActiveInstitutionRecipients(
    service,
    input.institutionId,
    input.recipientUserIds,
    input.requireAdmissionsScope !== false,
  );

  if (activeResult.recipients.length === 0) {
    return {
      skipped: true,
      reason: "NO_ELIGIBLE_RECIPIENTS",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  if (pilotTestScopeOnly && !activeResult.dataClassAvailable) {
    return {
      skipped: true,
      reason: "PILOT_TEST_SCOPE_ONLY",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  const scopeResolution = await resolveNotificationScopeAndRecipients(
    service,
    input,
    activeResult.recipients,
    activeResult.dataClassAvailable,
    pilotTestScopeOnly,
  );
  if (!scopeResolution.ok) {
    return {
      skipped: true,
      reason: scopeResolution.reason,
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  // Defense-in-depth: Stage 3A pilot mode never proceeds unless scopeKind === "TEST".
  if (pilotTestScopeOnly && scopeResolution.scopeKind !== "TEST") {
    return {
      skipped: true,
      reason: "PILOT_TEST_SCOPE_ONLY",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  const recipients = scopeResolution.recipients;
  const resolvedScopeId = scopeResolution.scopeId;
  const scopesAvailable = scopeResolution.scopesAvailable;

  // Fail-closed defense-in-depth before any service_role write.
  if (scopesAvailable && !isUuid(resolvedScopeId)) {
    return {
      skipped: true,
      reason: "UNRESOLVED_SCOPE",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  const category = input.category ?? categoryForEventType(input.eventType);
  const priority = input.priority ?? defaultPriorityForEventType(input.eventType);
  const importance = isCriticalNotificationPriority(priority) ? "IMPORTANT" : "NORMAL";
  const safeTitle = sanitizeNotificationText(input.title, 120);
  const safeBody = sanitizeNotificationText(input.bodyText, 240);
  const safeCta = isSafeRelativeAppPath(input.ctaPath) ? input.ctaPath : "/admissions/notifications";
  const ttlDays = Math.max(
    1,
    Math.min(
      input.ttlDays ??
        resolveNotificationTemplate(input.eventType).ttlDays ??
        DEFAULT_NOTIFICATION_TTL_DAYS,
      365,
    ),
  );
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  const mandatoryInApp = MANDATORY_IN_APP_CATEGORIES.has(category);

  // Load user category preferences. Missing row = defaults (all enabled).
  const { data: prefRows } = await service
    .from("notification_preferences")
    .select("user_id, in_app_enabled, push_enabled, non_critical_enabled")
    .eq("institution_id", input.institutionId)
    .eq("category", category)
    .in("user_id", recipients);

  const prefMap = new Map<
    string,
    { inApp: boolean; push: boolean; nonCritical: boolean }
  >();
  for (const row of prefRows ?? []) {
    prefMap.set(String(row.user_id), {
      inApp: row.in_app_enabled !== false,
      push: row.push_enabled !== false,
      nonCritical: row.non_critical_enabled !== false,
    });
  }

  const eligibleInApp: string[] = [];
  const eligiblePush = new Set<string>();
  const isCritical = isCriticalNotificationPriority(priority);

  for (const userId of recipients) {
    const pref = prefMap.get(userId) ?? {
      inApp: true,
      push: true,
      nonCritical: true,
    };
    const allowByCriticality = isCritical || pref.nonCritical;
    const allowInApp = mandatoryInApp || (pref.inApp && allowByCriticality);
    if (allowInApp) {
      eligibleInApp.push(userId);
    }
    if (pref.push && allowByCriticality) {
      eligiblePush.add(userId);
    }
  }

  if (eligibleInApp.length === 0) {
    return {
      skipped: true,
      reason: "SUPPRESSED_BY_PREFERENCE",
      scopeId: resolvedScopeId,
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  // Idempotent event record (scope-namespaced when data_scopes is active to avoid cross-scope dedupe collisions)
  const rawDedupeKey = typeof input.dedupeKey === "string" ? input.dedupeKey.trim() : "";
  const eventDedupeKey =
    rawDedupeKey.length > 0
      ? resolvedScopeId
        ? `${input.eventType}:${resolvedScopeId}:${rawDedupeKey}`
        : `${input.eventType}:${rawDedupeKey}`
      : null;

  let existingEvent: { id?: unknown; scope_id?: unknown } | null = null;
  if (eventDedupeKey !== null) {
    const existingRes = (await service
      .from("notification_events")
      .select(scopesAvailable ? "id, scope_id" : "id")
      .eq("institution_id", input.institutionId)
      .eq("dedupe_key", eventDedupeKey)
      .maybeSingle()) as unknown as {
      data: { id?: unknown; scope_id?: unknown } | null;
      error: DbErrorLike;
    };
    existingEvent = existingRes.data;
  }

  const existingScopeId =
    existingEvent && "scope_id" in existingEvent
      ? (existingEvent.scope_id ? String(existingEvent.scope_id) : null)
      : null;
  if (scopesAvailable && existingEvent && existingScopeId !== resolvedScopeId) {
    return {
      skipped: true,
      reason: "AMBIGUOUS_SCOPE",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  let eventId = existingEvent?.id ? String(existingEvent.id) : null;
  if (!eventId) {
    const eventPayload: Record<string, unknown> = {
      institution_id: input.institutionId,
      event_key: dbEventKeyForNotificationEventType(input.eventType),
      source_entity_type: input.sourceEntityType,
      source_entity_id: input.sourceEntityId,
      actor_user_id: isUuid(input.actorUserId) ? input.actorUserId : null,
      title: safeTitle,
      body_text: safeBody,
      cta_path: safeCta,
      importance,
      email_requested: false,
      recipient_count: eligibleInApp.length,
      metadata: input.metadata ?? {},
      status: "FANNED_OUT",
      dedupe_key: eventDedupeKey,
      ...(scopesAvailable ? { scope_id: resolvedScopeId } : {}),
    };

    const { data: insertedEvent, error: eventErr } = await service
      .from("notification_events")
      .insert(eventPayload)
      .select("id")
      .maybeSingle();

    if (eventErr) {
      if (eventErr.code === "23505" && eventDedupeKey !== null) {
        const racedRes = (await service
          .from("notification_events")
          .select(scopesAvailable ? "id, scope_id" : "id")
          .eq("institution_id", input.institutionId)
          .eq("dedupe_key", eventDedupeKey)
          .maybeSingle()) as unknown as {
          data: { id?: unknown; scope_id?: unknown } | null;
          error: DbErrorLike;
        };
        const raced = racedRes.data;
        const racedScopeId =
          raced && "scope_id" in raced
            ? (raced.scope_id ? String(raced.scope_id) : null)
            : null;
        if (scopesAvailable && raced && racedScopeId !== resolvedScopeId) {
          return {
            skipped: true,
            reason: "AMBIGUOUS_SCOPE",
            createdNotificationCount: 0,
            queuedPushCount: 0,
            realtimeSentCount: 0,
          };
        }
        eventId = raced?.id ? String(raced.id) : null;
      } else {
        logger.error("Notification event insert failed", {
          code: eventErr.code,
          eventType: input.eventType,
        });
      }
    } else if (insertedEvent?.id) {
      eventId = String(insertedEvent.id);
    }
  }

  if (!eventId) {
    return {
      skipped: false,
      reason: "EVENT_PERSIST_FAILED",
      scopeId: resolvedScopeId,
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  // Insert in-app notification rows idempotently against the partial unique index
  // notifications_inst_user_dedupe_uidx (institution_id, user_id, dedupe_key WHERE dedupe_key IS NOT NULL),
  // carrying the exact verified scope_id from notification_events.
  const rowsToInsert = eligibleInApp.map((userId) => ({
    institution_id: input.institutionId,
    event_id: eventId!,
    user_id: userId,
    title: safeTitle,
    body_text: safeBody,
    cta_path: safeCta,
    importance,
    event_type: input.eventType,
    category,
    priority,
    target_type: input.targetType,
    target_id: isUuid(input.targetId) ? input.targetId : null,
    dedupe_key: eventDedupeKey,
    expires_at: expiresAt,
    ...(scopesAvailable ? { scope_id: resolvedScopeId } : {}),
  }));

  const { inserted, fatalError } = await insertNotificationRowsIdempotent(
    service,
    rowsToInsert,
    input.eventType,
    eventDedupeKey !== null,
  );

  if (inserted.length === 0) {
    // Either already created for all recipients (fatalError=false) or failed with a non-dedupe error.
    return {
      skipped: false,
      ...(fatalError ? { reason: "NOTIFICATION_PERSIST_FAILED" } : {}),
      eventId,
      scopeId: resolvedScopeId,
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  // Emit minimal private Realtime broadcast payloads (no PII).
  let realtimeSentCount = 0;
  await Promise.all(
    inserted.map(async (row) => {
      const ok = await broadcastUserRealtimeSignal(service, {
        institutionId: input.institutionId,
        userId: row.user_id,
        event: "notification.created",
        payload: {
          id: row.id,
          eventType: input.eventType,
          priority,
          createdAt: row.created_at,
        },
      });
      if (ok) realtimeSentCount += 1;
    }),
  );

  // Queue Web Push deliveries if Web Push is enabled & configured.
  // A push queue failure NEVER deletes or invalidates stored in-app notifications.
  let queuedPushCount = 0;
  if (isWebPushEnabled() && readVapidConfigFromEnv()) {
    const pushUserIds = inserted
      .map((row) => row.user_id)
      .filter((uid) => eligiblePush.has(uid));

    if (pushUserIds.length > 0) {
      try {
        const { data: subs } = await service
          .from("push_subscriptions")
          .select("id, user_id")
          .eq("institution_id", input.institutionId)
          .eq("enabled", true)
          .is("disabled_at", null)
          .in("user_id", pushUserIds);

        if (subs && subs.length > 0) {
          const notifByUser = new Map(inserted.map((row) => [row.user_id, row.id]));
          const pushRows = subs
            .map((sub) => {
              const notificationId = notifByUser.get(String(sub.user_id));
              if (!notificationId) return null;
              return {
                institution_id: input.institutionId,
                notification_id: notificationId,
                subscription_id: String(sub.id),
                user_id: String(sub.user_id),
                status: "QUEUED",
                dedupe_key: `push:${notificationId}:${sub.id}`,
                attempt_count: 0,
                max_attempts: 3,
                next_attempt_at: new Date().toISOString(),
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);

          if (pushRows.length > 0) {
            const { data: queuedRows } = await service
              .from("push_deliveries")
              .upsert(pushRows, {
                onConflict: "dedupe_key",
                ignoreDuplicates: true,
              })
              .select("id");
            queuedPushCount = queuedRows?.length ?? 0;
          }
        }
      } catch {
        logger.warn("Push delivery enqueue failed safely", {
          eventType: input.eventType,
        });
      }
    }
  }

  return {
    skipped: false,
    ...(fatalError ? { reason: "NOTIFICATION_PARTIAL_FAILURE" } : {}),
    eventId,
    scopeId: resolvedScopeId,
    createdNotificationCount: inserted.length,
    queuedPushCount,
    realtimeSentCount,
  };
}

export { safePushCopyForEvent };
