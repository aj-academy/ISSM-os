import "server-only";

import { buildCallsSummary } from "@/lib/admissions/calls-summary";
import { resolveDateRangePreset } from "@/lib/admissions/date-range-presets";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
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
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  isMissingCrmRpcError,
  recordCrmEvent,
  recordRequiredCrmEvent,
  throwMappedAdmissionsRpcError,
  type AdmissionLeadCrmEvent,
} from "@/server/services/admissions/crm-events";
import { assertCanAccessAssignedLead } from "@/server/services/admissions/lead-access";
import {
  type AdmissionCallsListResult,
  type AdmissionLeadCall,
  type AdmissionLeadFollowupRecord,
  type AdmissionLeadStatus,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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

/**
 * Paginated Calls / Activities list with filter-consistent KPI aggregates.
 * TEAM scope requires canManageLeadOps; counsellor filters are ignored for MY.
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

  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
  const timeZone = await getInstitutionTimezone(institutionId);
  const from = (scopedQuery.page - 1) * scopedQuery.pageSize;
  const to = from + scopedQuery.pageSize - 1;

  let pageRequest = supabase
    .from("admission_lead_calls")
    .select(CALL_SELECT, { count: "exact" })
    .eq("institution_id", institutionId)
    .is("admission_leads.deleted_at", null)
    .order("called_at", { ascending: false })
    .range(from, to);
  pageRequest = applyCallFilters(pageRequest, scopedQuery, ctx.session.user.id, timeZone);

  let aggRequest = supabase
    .from("admission_lead_calls")
    .select(
      `
      outcome,
      duration_seconds,
      lead_id,
      staff_user_id,
      called_at,
      users!admission_lead_calls_staff_user_id_fkey ( full_name ),
      admission_leads!inner ( programme_id, lead_number, first_name, last_name, mobile, deleted_at )
    `,
    )
    .eq("institution_id", institutionId)
    .is("admission_leads.deleted_at", null)
    .order("called_at", { ascending: false })
    .limit(5000);
  aggRequest = applyCallFilters(aggRequest, scopedQuery, ctx.session.user.id, timeZone);

  const [pageResult, aggResult] = await Promise.all([pageRequest, aggRequest]);
  if (pageResult.error) {
    logger.error("Admissions call list failed", { code: pageResult.error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  if (aggResult.error) {
    logger.error("Admissions call aggregate failed", { code: aggResult.error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const rows = (pageResult.data ?? []).map((row) => mapCallRow(row as Record<string, unknown>));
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

  const aggRows = (aggResult.data ?? []).map((row) => {
    const staff = one(row.users as { full_name: string } | { full_name: string }[] | null);
    return {
      outcome: String(row.outcome),
      duration_seconds: (row.duration_seconds as number | null) ?? null,
      lead_id: row.lead_id as string,
      staff_user_id: row.staff_user_id as string,
      staff_name: staff?.full_name ?? null,
      called_at: row.called_at as string,
    };
  });

  return {
    rows,
    total: pageResult.count ?? rows.length,
    page: scopedQuery.page,
    pageSize: scopedQuery.pageSize,
    summary: buildCallsSummary(aggRows),
  };
}
