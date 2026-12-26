import "server-only";

import { buildCallsSummary, emptyCallsOutcomeBreakdown } from "@/lib/admissions/calls-summary";
import { resolveDateRangePreset } from "@/lib/admissions/date-range-presets";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { isStatementTimeoutError } from "@/lib/network/statement-timeout";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  admissionCallsListQuerySchema,
  admissionLeadCallLogSchema,
  admissionLeadCallsListForLeadSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsCrmWriter,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { isServiceRoleConfigured } from "@/server/db/service-role-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  isMissingCrmRpcError,
  recordCrmEvent,
  recordRequiredCrmEvent,
  throwMappedAdmissionsRpcError,
  type AdmissionLeadCrmEvent,
} from "@/server/services/admissions/crm-events";
import { assertCanAccessAssignedLead } from "@/server/services/admissions/lead-access";
import { loadServiceLeadReadAccess } from "@/server/services/admissions/lead-read-access";
import {
  type AdmissionCallsListResult,
  type AdmissionCallsSummary,
  type AdmissionLeadCall,
  type AdmissionLeadFollowupRecord,
  type AdmissionLeadStatus,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

async function assertCanMutateLead(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  ctx: AdmissionsAccessContext,
  leadId: string,
) {
  const { data: lead, error } = await supabase
    .from("admission_leads")
    .select("assigned_to_user_id")
    .eq("id", leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, (lead.assigned_to_user_id as string | null) ?? null);
}

function mapWriteError(error: { message?: string; code?: string } | null, conflictMessage: string) {
  const message = error?.message ?? "";
  if (error?.code === "23505") throw new AppError("CONFLICT", conflictMessage);
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions call log write failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_LEAD_CALL",
    entityId,
    before: null,
    after,
  });
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

const CALL_SELECT = `
  *,
  users!admission_lead_calls_staff_user_id_fkey ( full_name ),
  admission_leads!inner ( lead_number, first_name, middle_name, last_name, mobile, assigned_to_user_id, programme_id, deleted_at )
`;

function mapCallRow(row: Record<string, unknown>): AdmissionLeadCall {
  const staff = one(row.users as { full_name: string } | { full_name: string }[] | null);
  const lead = one(
    row.admission_leads as Record<string, unknown> | Record<string, unknown>[] | null,
  );
  const { users: _u, admission_leads: _l, ...rest } = row;
  return {
    ...(rest as AdmissionLeadCall),
    staff_name: staff?.full_name ?? null,
    lead_number: lead?.lead_number as string | undefined,
    lead_first_name: lead?.first_name as string | undefined,
    lead_middle_name: (lead?.middle_name as string | null | undefined) ?? null,
    lead_last_name: lead?.last_name as string | undefined,
    lead_mobile: (lead?.mobile as string | null | undefined) ?? null,
  };
}

/**
 * Logs a call outcome for a lead.
 * CALLBACK_REQUESTED requires followupDueAt (validation) and creates a scheduled
 * follow-up. Other outcomes create a follow-up only when createFollowupAfterCall
 * is explicitly set with a due time.
 */
export type LogCallResult = AdmissionLeadCall & {
  createdFollowupId: string | null;
  createdFollowup?: AdmissionLeadFollowupRecord | null;
  crmEvents?: AdmissionLeadCrmEvent[];
  leadStatus?: AdmissionLeadStatus;
  nextFollowUpAt?: string | null;
  idempotentReplay?: boolean;
};

export async function logCall(
  input: unknown,
  clientInstitutionId: string,
): Promise<LogCallResult> {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadCallLogSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const calledAt = data.calledAt ? new Date(data.calledAt).toISOString() : new Date().toISOString();
  const shouldCreateFollowup =
    Boolean(data.followupDueAt) &&
    (data.createFollowupAfterCall ||
      data.outcome === "CALLBACK_REQUESTED" ||
      data.outcome === "FOLLOW_UP_REQUIRED");

  const { data: rpcPayload, error: rpcError } = await supabase.rpc("admissions_crm_log_call", {
    p_lead_id: data.leadId,
    p_outcome: data.outcome,
    p_called_at: calledAt,
    p_duration_seconds: data.durationSeconds ?? null,
    p_remarks: data.remarks ?? null,
    p_create_followup: shouldCreateFollowup,
    p_followup_due_at: data.followupDueAt ? new Date(data.followupDueAt).toISOString() : null,
    p_followup_summary: data.followupSummary ?? null,
    p_client_request_id: data.clientRequestId ?? null,
  });

  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const call = payload.call as AdmissionLeadCall;
    const staffName = (payload.staff_name as string | null | undefined) ?? null;
    const createdFollowup =
      (payload.created_followup as AdmissionLeadFollowupRecord | null | undefined) ?? null;
    const crmEvents = Array.isArray(payload.crm_events)
      ? (payload.crm_events as AdmissionLeadCrmEvent[])
      : [];
    invalidateCallsSummaryForInstitution(ctx.session.user.institution_id);
    return {
      ...call,
      staff_name: staffName,
      createdFollowupId: createdFollowup?.id ?? null,
      createdFollowup: createdFollowup ? { ...createdFollowup, created_by_name: staffName } : null,
      crmEvents,
      leadStatus: (payload.lead_status as AdmissionLeadStatus | undefined) ?? undefined,
      nextFollowUpAt: (payload.next_follow_up_at as string | null | undefined) ?? null,
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  }

  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Lead was not found.",
      conflictMessage: "This call activity has already been recorded.",
      logContext: "Admissions call log RPC failed",
    });
  }

  // Fallback path for pre-migration / mocked environments.
  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("id, status, assigned_to_user_id, next_follow_up_at")
    .eq("id", data.leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, (lead.assigned_to_user_id as string | null) ?? null);

  const successfulContact = data.outcome === "CONNECTED" || data.outcome === "INTERESTED";
  let leadStatus = lead.status as AdmissionLeadStatus;
  let nextFollowUpAt = (lead.next_follow_up_at as string | null | undefined) ?? null;
  const crmEvents: AdmissionLeadCrmEvent[] = [];
  if (shouldCreateFollowup && ["CONVERTED", "CLOSED", "NOT_INTERESTED"].includes(lead.status)) {
    throw new AppError("VALIDATION_ERROR", "Follow-ups cannot be scheduled on terminal leads.");
  }

  const { data: row, error } = await supabase
    .from("admission_lead_calls")
    .insert({
      institution_id: ctx.session.user.institution_id,
      lead_id: data.leadId,
      staff_user_id: ctx.session.user.id,
      called_at: calledAt,
      outcome: data.outcome,
      duration_seconds: data.durationSeconds,
      remarks: data.remarks,
      created_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to log call.");

  // CONNECTED = successful contact -> move NEW -> CONTACTED.
  // NO_ANSWER / BUSY / ATTEMPTED must not auto-close or mark not-interested.
  let advancedFromNew = false;
  if (successfulContact && lead.status === "NEW") {
    const { data: contactedLead, error: statusError } = await supabase
      .from("admission_leads")
      .update({ status: "CONTACTED", updated_by: ctx.session.user.id })
      .eq("id", data.leadId)
      .eq("institution_id", ctx.session.user.institution_id)
      .eq("status", "NEW")
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (statusError) mapWriteError(statusError, "Unable to update lead after connected call.");
    advancedFromNew = Boolean(contactedLead);
    if (advancedFromNew) leadStatus = "CONTACTED";
  }

  const [, callEv, statusEv] = await Promise.all([
    audit(ctx.session, "LEAD_CALL_LOGGED", row!.id, {
      lead_id: data.leadId,
      outcome: data.outcome,
    }),
    recordRequiredCrmEvent(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: data.leadId,
      eventType: "CALL_LOGGED",
      performedBy: ctx.session.user.id,
      callId: row!.id,
      toValue: data.outcome,
      remarks: data.remarks ?? null,
    }),
    advancedFromNew
      ? recordRequiredCrmEvent(supabase, {
          institutionId: ctx.session.user.institution_id,
          leadId: data.leadId,
          eventType: "STATUS_CHANGED",
          performedBy: ctx.session.user.id,
          fromValue: "NEW",
          toValue: "CONTACTED",
          remarks: "Auto-advanced after connected call.",
        })
      : Promise.resolve(null),
  ]);
  crmEvents.push(callEv);
  if (statusEv) crmEvents.push(statusEv);
  void recordCrmEvent;

  let createdFollowupId: string | null = null;
  let createdFollowup: AdmissionLeadFollowupRecord | null = null;
  if (shouldCreateFollowup && data.followupDueAt) {
    const { createScheduledFollowup } = await import("@/server/services/admissions/lead-followups");
    const followup = await createScheduledFollowup(
      {
        leadId: data.leadId,
        followUpType: "CALL",
        summary: data.followupSummary || `Callback for lead ${data.leadId}`,
        dueAt: data.followupDueAt,
      },
      clientInstitutionId,
      { ctx, supabase, verifiedLead: lead as { id: string; status: string; assigned_to_user_id: string | null } },
    );
    createdFollowupId = followup.id;
    createdFollowup = followup;
    if (followup.nextFollowUpAt !== undefined) {
      nextFollowUpAt = followup.nextFollowUpAt ?? nextFollowUpAt;
    }
    if (Array.isArray(followup.crmEvents)) {
      crmEvents.push(...followup.crmEvents);
    }
  }

  invalidateCallsSummaryForInstitution(ctx.session.user.institution_id);
  return {
    ...(row as AdmissionLeadCall),
    createdFollowupId,
    createdFollowup,
    crmEvents,
    leadStatus,
    nextFollowUpAt,
    idempotentReplay: false,
  };
}

export async function listCallsForLead(input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const { leadId } = parseOrThrow(admissionLeadCallsListForLeadSchema, input);
  const supabase = await createAuthenticatedServerClient();
  await assertCanMutateLead(supabase, ctx, leadId);
  const { data, error } = await supabase
    .from("admission_lead_calls")
    .select("*, users!admission_lead_calls_staff_user_id_fkey ( full_name )")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .order("called_at", { ascending: false })
    .limit(200);
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => {
    const staff = one(row.users as { full_name: string } | { full_name: string }[] | null);
    const { users: _u, ...rest } = row as Record<string, unknown>;
    return { ...(rest as AdmissionLeadCall), staff_name: staff?.full_name ?? null };
  });
}

type CallsQuery = ReturnType<typeof admissionCallsListQuerySchema.parse>;

function applyCallFilters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request: any,
  query: CallsQuery,
  sessionUserId: string,
  timeZone: string | null = null,
) {
  if (query.scope === "MY") {
    request = request.eq("staff_user_id", sessionUserId);
  } else if (query.counsellorIds.length > 0) {
    request = request.in("staff_user_id", query.counsellorIds);
  }
  if (query.outcomes.length > 0) {
    request = request.in("outcome", query.outcomes);
  }
  if (query.programmeId) {
    request = request.eq("admission_leads.programme_id", query.programmeId);
  }
  const range = resolveDateRangePreset(
    query.datePreset,
    query.dateFrom,
    query.dateTo,
    new Date(),
    timeZone,
  );
  if (range.from) request = request.gte("called_at", range.from);
  if (range.to) request = request.lte("called_at", range.to);
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(
      ["lead_number", "first_name", "last_name", "mobile"],
      term,
    );
    if (filters) {
      request = request.or(filters, { referencedTable: "admission_leads" });
    }
  }
  return request;
}

const CALLS_SUMMARY_CACHE_TTL_MS = 30_000;
const CALLS_SUMMARY_CHUNK_SIZE = 1000;
const CALLS_SUMMARY_MAX_ROWS = 50_000;
const callsSummaryCache = new Map<string, { at: number; summary: AdmissionCallsSummary }>();

function readCallsSummaryCache(key: string): AdmissionCallsSummary | null {
  const hit = callsSummaryCache.get(key);
  if (!hit || Date.now() - hit.at > CALLS_SUMMARY_CACHE_TTL_MS) return null;
  return hit.summary;
}

function writeCallsSummaryCache(key: string, summary: AdmissionCallsSummary): void {
  if (callsSummaryCache.size > 500) {
    const now = Date.now();
    for (const [k, entry] of callsSummaryCache.entries()) {
      if (now - entry.at > CALLS_SUMMARY_CACHE_TTL_MS) callsSummaryCache.delete(k);
    }
  }
  callsSummaryCache.set(key, { at: Date.now(), summary });
}

export function invalidateCallsSummaryForInstitution(institutionId: string): void {
  if (!institutionId) return;
  const marker = `"institutionId":"${institutionId}"`;
  for (const key of callsSummaryCache.keys()) {
    if (key.includes(marker)) {
      callsSummaryCache.delete(key);
    }
  }
}

function applyCallScopeFilter(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request: any,
  access: Awaited<ReturnType<typeof loadServiceLeadReadAccess>> | null,
) {
  if (!access) return request;
  if (!access.includeUnscoped) return request.in("scope_id", access.scopeIds);
  if (access.scopeIds.length === 0) return request.is("scope_id", null);
  return request.or(`scope_id.is.null,scope_id.in.(${access.scopeIds.join(",")})`);
}

function throwCallListError(error: { code?: string; message?: string }, phase: string): never {
  const code = error.code ?? "UNKNOWN";
  logger.error("Admissions call list failed", { code, phase });
  if (code === "57014" || /canceling statement due to statement timeout/i.test(error.message ?? "")) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Call activity is taking too long under current load. Please narrow the date range and retry.",
    );
  }
  throw new AppError("INTERNAL_ERROR");
}

/**
 * Paginated Calls / Activities list with filter-consistent KPI aggregates.
 * TEAM scope requires canManageLeadOps; counsellor filters are ignored for MY.
 * Uses flat indexed queries + page-level batch hydration (avoids nested RLS joins)
 * and 30s permission-scoped summary caching so pagination never re-aggregates.
 */
export async function listCalls(input: unknown): Promise<AdmissionCallsListResult> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionCallsListQuerySchema, input);
  if (query.scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  // MY scope always forces current user — ignore counsellor URL params.
  const scopedQuery: CallsQuery =
    query.scope === "MY" ? { ...query, counsellorIds: [] } : query;

  const institutionId = ctx.session.user.institution_id;
  const startedAt = Date.now();
  const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
  const [timeZone, access] = await Promise.all([
    getInstitutionTimezone(institutionId),
    isServiceRoleConfigured()
      ? loadServiceLeadReadAccess(institutionId, ctx.session.user.id).catch(() => null)
      : Promise.resolve(null),
  ]);
  if (access?.empty) {
    return {
      rows: [],
      total: 0,
      page: scopedQuery.page,
      pageSize: scopedQuery.pageSize,
      summary: buildCallsSummary([]),
    };
  }
  const supabase = access?.supabase ?? (await createAuthenticatedServerClient());
  const from = (scopedQuery.page - 1) * scopedQuery.pageSize;
  const to = from + scopedQuery.pageSize - 1;
  const needsLeadJoin = Boolean(scopedQuery.programmeId || scopedQuery.search);

  const summaryCacheKey = JSON.stringify({
    institutionId,
    actor: ctx.session.user.id,
    scope: scopedQuery.scope,
    counsellorIds: [...scopedQuery.counsellorIds].sort(),
    outcomes: [...scopedQuery.outcomes].sort(),
    programmeId: scopedQuery.programmeId ?? "",
    datePreset: scopedQuery.datePreset,
    dateFrom: scopedQuery.dateFrom ?? "",
    dateTo: scopedQuery.dateTo ?? "",
    search: scopedQuery.search ?? "",
  });
  const cachedSummary = readCallsSummaryCache(summaryCacheKey);

  const pageStartedAt = Date.now();
  let pageRequest = needsLeadJoin
    ? supabase
        .from("admission_lead_calls")
        .select(CALL_SELECT, { count: "exact" })
        .eq("institution_id", institutionId)
        .is("admission_leads.deleted_at", null)
        .order("called_at", { ascending: false })
        .range(from, to)
    : supabase
        .from("admission_lead_calls")
        .select("*", { count: "exact" })
        .eq("institution_id", institutionId)
        .order("called_at", { ascending: false })
        .range(from, to);
  pageRequest = applyCallScopeFilter(pageRequest, access);
  pageRequest = applyCallFilters(pageRequest, scopedQuery, ctx.session.user.id, timeZone);

  const loadSummary = async (): Promise<AdmissionCallsSummary> => {
    if (cachedSummary) return cachedSummary;

    // Prefer single-pass PostgreSQL GROUP BY RPC when deployed (zero row-limit truncation).
    if (access && typeof access.supabase.rpc === "function") {
      const range = resolveDateRangePreset(
        scopedQuery.datePreset,
        scopedQuery.dateFrom,
        scopedQuery.dateTo,
        new Date(),
        timeZone,
      );
      const staffFilter =
        scopedQuery.scope === "MY"
          ? [ctx.session.user.id]
          : scopedQuery.counsellorIds.length > 0
            ? scopedQuery.counsellorIds
            : null;
      const { data: rpcSummary, error: rpcError } = await access.supabase.rpc(
        "admissions_calls_summary_agg",
        {
          p_institution_id: institutionId,
          p_scope_ids: access.scopeIds,
          p_include_unscoped: access.includeUnscoped,
          p_staff_user_ids: staffFilter,
          p_outcomes: scopedQuery.outcomes.length > 0 ? scopedQuery.outcomes : null,
          p_programme_id: scopedQuery.programmeId ?? null,
          p_from: range.from ?? null,
          p_to: range.to ?? null,
          p_search: scopedQuery.search ? sanitizeSearchTerm(scopedQuery.search) : null,
          p_assigned_to_user_id: access.assignedToUserId ?? null,
          p_time_zone: timeZone ?? "UTC",
        },
      );
      if (!rpcError && rpcSummary && typeof rpcSummary === "object") {
        const raw = rpcSummary as Record<string, unknown>;
        const totalCalls = Number(raw.totalCalls ?? 0);
        const connected = Number(raw.connected ?? 0);
        const durationSum = Number(raw.durationSum ?? 0);
        const durationCount = Number(raw.durationCount ?? 0);
        const outcomeBreakdown = emptyCallsOutcomeBreakdown();
        const rawBreakdown = (raw.outcomeBreakdown ?? {}) as Record<string, unknown>;
        for (const key of Object.keys(outcomeBreakdown)) {
          if (key in rawBreakdown) {
            outcomeBreakdown[key as keyof typeof outcomeBreakdown] = Number(rawBreakdown[key] ?? 0);
          }
        }
        const computed: AdmissionCallsSummary = {
          totalCalls,
          connected,
          connectedRate: totalCalls > 0 ? connected / totalCalls : null,
          noAnswer: Number(raw.noAnswer ?? 0),
          callbackRequired: Number(raw.callbackRequired ?? 0),
          uniqueLeads: Number(raw.uniqueLeads ?? 0),
          averageDurationSeconds: durationCount > 0 ? durationSum / durationCount : null,
          outcomeBreakdown,
          counsellorStats: Array.isArray(raw.counsellorStats)
            ? (raw.counsellorStats as AdmissionCallsSummary["counsellorStats"])
            : [],
          dailyTrend: Array.isArray(raw.dailyTrend)
            ? (raw.dailyTrend as AdmissionCallsSummary["dailyTrend"])
            : [],
        };
        writeCallsSummaryCache(summaryCacheKey, computed);
        return computed;
      }
      if (rpcError && isStatementTimeoutError(rpcError)) {
        throwCallListError(rpcError, "aggregate");
      }
    }

    const aggRows: Array<{
      outcome: string;
      duration_seconds: number | null;
      lead_id: string;
      staff_user_id: string;
      called_at: string;
    }> = [];
    for (let offset = 0; offset < CALLS_SUMMARY_MAX_ROWS; offset += CALLS_SUMMARY_CHUNK_SIZE) {
      let chunkReq = needsLeadJoin
        ? supabase
            .from("admission_lead_calls")
            .select(
              "outcome, duration_seconds, lead_id, staff_user_id, called_at, admission_leads!inner ( id )",
            )
            .eq("institution_id", institutionId)
            .is("admission_leads.deleted_at", null)
            .order("called_at", { ascending: false })
            .range(offset, offset + CALLS_SUMMARY_CHUNK_SIZE - 1)
        : supabase
            .from("admission_lead_calls")
            .select("outcome, duration_seconds, lead_id, staff_user_id, called_at")
            .eq("institution_id", institutionId)
            .order("called_at", { ascending: false })
            .range(offset, offset + CALLS_SUMMARY_CHUNK_SIZE - 1);
      chunkReq = applyCallScopeFilter(chunkReq, access);
      chunkReq = applyCallFilters(chunkReq, scopedQuery, ctx.session.user.id, timeZone);
      const { data: chunkData, error: chunkError } = await chunkReq;
      if (chunkError) throwCallListError(chunkError, "aggregate");
      const batch = (chunkData ?? []) as Array<{
        outcome: string;
        duration_seconds: number | null;
        lead_id: string;
        staff_user_id: string;
        called_at: string;
      }>;
      aggRows.push(...batch);
      if (batch.length < CALLS_SUMMARY_CHUNK_SIZE) break;
    }
    if (aggRows.length >= CALLS_SUMMARY_MAX_ROWS) {
      logger.warn("Admissions call summary fallback reached safety ceiling", {
        maxRows: CALLS_SUMMARY_MAX_ROWS,
        scope: scopedQuery.scope,
      });
    }

    const staffIds = [...new Set(aggRows.map((r) => r.staff_user_id).filter(Boolean))];
    const staffNames = new Map<string, string>();
    if (staffIds.length > 0) {
      const { data: usersData } = await supabase
        .from("users")
        .select("id, full_name")
        .in("id", staffIds);
      for (const u of (usersData ?? []) as Array<{ id: string; full_name: string | null }>) {
        if (u.full_name) staffNames.set(u.id, u.full_name);
      }
    }

    const computed = buildCallsSummary(
      aggRows.map((row) => ({
        outcome: String(row.outcome),
        duration_seconds: row.duration_seconds ?? null,
        lead_id: row.lead_id,
        staff_user_id: row.staff_user_id,
        staff_name: staffNames.get(row.staff_user_id) ?? null,
        called_at: row.called_at,
      })),
    );
    writeCallsSummaryCache(summaryCacheKey, computed);
    return computed;
  };

  const [pageResult, summary] = await Promise.all([pageRequest, loadSummary()]);
  const pageMs = Date.now() - pageStartedAt;
  if (pageResult.error) throwCallListError(pageResult.error, "page");

  let rows: AdmissionLeadCall[];
  if (needsLeadJoin) {
    rows = (pageResult.data ?? []).map((row) => mapCallRow(row as Record<string, unknown>));
  } else {
    const rawPage = (pageResult.data ?? []) as AdmissionLeadCall[];
    const pageLeadIds = [...new Set(rawPage.map((r) => r.lead_id).filter(Boolean))];
    const pageStaffIds = [...new Set(rawPage.map((r) => r.staff_user_id).filter(Boolean))];
    const [leadsRes, usersRes] = await Promise.all([
      pageLeadIds.length > 0
        ? supabase
            .from("admission_leads")
            .select("id, lead_number, first_name, middle_name, last_name, mobile, deleted_at")
            .eq("institution_id", institutionId)
            .in("id", pageLeadIds)
        : Promise.resolve({ data: [] }),
      pageStaffIds.length > 0
        ? supabase.from("users").select("id, full_name").in("id", pageStaffIds)
        : Promise.resolve({ data: [] }),
    ]);
    const leadMap = new Map<string, Record<string, unknown>>();
    for (const l of (leadsRes.data ?? []) as Record<string, unknown>[]) {
      if (l.id) leadMap.set(String(l.id), l);
    }
    const staffMap = new Map<string, string>();
    for (const u of (usersRes.data ?? []) as Array<{ id: string; full_name: string | null }>) {
      if (u.full_name) staffMap.set(u.id, u.full_name);
    }
    rows = rawPage
      .filter((row) => {
        const lead = leadMap.get(row.lead_id);
        return !lead || lead.deleted_at == null;
      })
      .map((row) => {
        const lead = leadMap.get(row.lead_id);
        return {
          ...row,
          staff_name: staffMap.get(row.staff_user_id) ?? null,
          lead_number: lead?.lead_number as string | undefined,
          lead_first_name: lead?.first_name as string | undefined,
          lead_middle_name: (lead?.middle_name as string | null | undefined) ?? null,
          lead_last_name: lead?.last_name as string | undefined,
          lead_mobile: (lead?.mobile as string | null | undefined) ?? null,
        };
      });
  }

  const leadIds = [...new Set(rows.map((row) => row.lead_id))];
  if (leadIds.length > 0) {
    const { data: followups } = await supabase
      .from("admission_lead_followups")
      .select("lead_id, due_at")
      .eq("institution_id", institutionId)
      .eq("status", "OPEN")
      .in("lead_id", leadIds)
      .not("due_at", "is", null)
      .order("due_at", { ascending: true });
    const nextByLead = new Map<string, string>();
    for (const row of followups ?? []) {
      const leadId = row.lead_id as string;
      if (!nextByLead.has(leadId) && row.due_at) nextByLead.set(leadId, row.due_at as string);
    }
    for (const row of rows) {
      row.next_follow_up_at = nextByLead.get(row.lead_id) ?? null;
    }
  }

  const totalMs = Date.now() - startedAt;
  if (totalMs >= 1_500) {
    logger.warn("Admissions call list slow", {
      totalMs,
      pageMs,
      cacheHit: Boolean(cachedSummary),
      scope: scopedQuery.scope,
      rows: rows.length,
    });
  }

  return {
    rows,
    total: pageResult.count ?? rows.length,
    page: scopedQuery.page,
    pageSize: scopedQuery.pageSize,
    summary,
  };
}
