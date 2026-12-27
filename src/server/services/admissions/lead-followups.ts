import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { parseUuid } from "@/lib/ids/uuid";
import { logger } from "@/lib/logger/logger";
import {
  admissionLeadFollowupCancelSchema,
  admissionLeadFollowupCompleteSchema,
  admissionLeadFollowupRescheduleSchema,
  admissionLeadScheduledFollowupInputSchema,
  admissionWorkQueueQuerySchema,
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
import type { AdmissionLeadFollowupRecord } from "@/types/admissions";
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

/**
 * Keep denormalized lead.next_follow_up_at aligned with the earliest OPEN
 * scheduled follow-up so Manager dashboards and Lead Desk queues stay in sync
 * with counsellor My Work (which reads admission_lead_followups.due_at).
 */
async function syncLeadNextFollowUpAt(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: { institutionId: string; leadId: string; actorUserId: string },
) {
  const { data: openRows, error } = await supabase
    .from("admission_lead_followups")
    .select("due_at")
    .eq("institution_id", input.institutionId)
    .eq("lead_id", input.leadId)
    .eq("status", "OPEN")
    .not("due_at", "is", null)
    .order("due_at", { ascending: true })
    .limit(1);
  if (error) {
    logger.error("syncLeadNextFollowUpAt list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const nextDue = openRows?.[0]?.due_at ?? null;
  const { error: updateError } = await supabase
    .from("admission_leads")
    .update({
      next_follow_up_at: nextDue,
      updated_by: input.actorUserId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.leadId)
    .eq("institution_id", input.institutionId)
    .is("deleted_at", null);
  if (updateError) {
    logger.error("syncLeadNextFollowUpAt update failed", { code: updateError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (nextDue as string | null) ?? null;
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
  logger.error("Admissions follow-up write failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function mapRpcError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN") || error?.code === "42501") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Follow-up was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^.*ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions follow-up RPC failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_LEAD_FOLLOWUP",
    entityId,
    before,
    after,
  });
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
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

function startOfUtcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function endOfUtcDay(date = new Date()) {
  const start = startOfUtcDay(date);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

const FOLLOWUP_SELECT = `
  *,
  admission_leads!admission_lead_followups_lead_id_fkey!inner (
    lead_number, first_name, middle_name, last_name, assigned_to_user_id, programme_id, deleted_at,
    programmes!admission_leads_programme_id_fkey ( code, name )
  )
`;

function mapFollowupRow(row: Record<string, unknown>): AdmissionLeadFollowupRecord {
  const lead = one(
    row.admission_leads as Record<string, unknown> | Record<string, unknown>[] | null,
  );
  const programme = lead
    ? one(lead.programmes as Record<string, unknown> | Record<string, unknown>[] | null)
    : null;
  const { admission_leads: _l, ...rest } = row;
  return {
    ...(rest as AdmissionLeadFollowupRecord),
    lead_number: lead?.lead_number as string | undefined,
    lead_first_name: lead?.first_name as string | undefined,
    lead_middle_name: (lead?.middle_name as string | null | undefined) ?? null,
    lead_last_name: lead?.last_name as string | undefined,
    assigned_to_user_id: (lead?.assigned_to_user_id as string | null | undefined) ?? null,
    programme_id: (lead?.programme_id as string | null | undefined) ?? null,
    programme_code: (programme?.code as string | null | undefined) ?? null,
    programme_name: (programme?.name as string | null | undefined) ?? null,
  };
}

/** Creates a scheduled OPEN follow-up. due_at is required. */
export type FollowupMutationResult = AdmissionLeadFollowupRecord & {
  crmEvents?: AdmissionLeadCrmEvent[];
  nextFollowUpAt?: string | null;
  idempotentReplay?: boolean;
};

export async function createScheduledFollowup(
  input: unknown,
  clientInstitutionId: string,
  preverified?: {
    ctx?: AdmissionsAccessContext;
    supabase?: Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
    verifiedLead?: { id: string; status: string; assigned_to_user_id: string | null };
  },
): Promise<FollowupMutationResult> {
  requireConfigured();
  const ctx = preverified?.ctx ?? (await requireAdmissionsCrmWriter());
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadScheduledFollowupInputSchema, input);
  const supabase = preverified?.supabase ?? (await createAuthenticatedServerClient());
  const dueAt = new Date(data.dueAt).toISOString();

  const { data: rpcPayload, error: rpcError } = await supabase.rpc(
    "admissions_crm_schedule_followup",
    {
      p_lead_id: data.leadId,
      p_follow_up_type: data.followUpType,
      p_summary: data.summary,
      p_due_at: dueAt,
      p_client_request_id: data.clientRequestId ?? null,
    },
  );
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const followup = payload.followup as AdmissionLeadFollowupRecord;
    const staffName = (payload.staff_name as string | null | undefined) ?? null;
    const crmEvent = (payload.crm_event as AdmissionLeadCrmEvent | null | undefined) ?? null;
    return {
      ...followup,
      created_by_name: staffName,
      crmEvents: crmEvent ? [crmEvent] : [],
      nextFollowUpAt: (payload.next_follow_up_at as string | null | undefined) ?? null,
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Lead was not found.",
      conflictMessage: "Follow-up was already scheduled.",
      logContext: "Admissions schedule follow-up RPC failed",
    });
  }

  let lead = preverified?.verifiedLead ?? null;
  if (!lead) {
    const { data: leadRow, error: leadError } = await supabase
      .from("admission_leads")
      .select("id, status, deleted_at, assigned_to_user_id")
      .eq("id", data.leadId)
      .eq("institution_id", ctx.session.user.institution_id)
      .is("deleted_at", null)
      .maybeSingle();
    if (leadError) throw new AppError("INTERNAL_ERROR");
    if (!leadRow) throw new AppError("NOT_FOUND", "Lead was not found.");
    assertCanAccessAssignedLead(ctx, (leadRow.assigned_to_user_id as string | null) ?? null);
    lead = {
      id: leadRow.id as string,
      status: String(leadRow.status),
      assigned_to_user_id: (leadRow.assigned_to_user_id as string | null) ?? null,
    };
  }
  if (["CONVERTED", "CLOSED", "NOT_INTERESTED"].includes(lead.status)) {
    throw new AppError("VALIDATION_ERROR", "Follow-ups cannot be scheduled on terminal leads.");
  }

  const { data: row, error } = await supabase
    .from("admission_lead_followups")
    .insert({
      institution_id: ctx.session.user.institution_id,
      lead_id: data.leadId,
      follow_up_type: data.followUpType,
      summary: data.summary,
      status: "OPEN",
      due_at: dueAt,
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to schedule follow-up.");

  const [, createdEvent, nextFollowUpAt] = await Promise.all([
    audit(ctx.session, "FOLLOWUP_SCHEDULED", row!.id, null, {
      lead_id: data.leadId,
      follow_up_type: data.followUpType,
      due_at: dueAt,
    }),
    recordRequiredCrmEvent(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: data.leadId,
      eventType: "FOLLOW_UP_CREATED",
      performedBy: ctx.session.user.id,
      followupId: row!.id,
      toValue: dueAt,
      remarks: data.summary,
    }),
    syncLeadNextFollowUpAt(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: data.leadId,
      actorUserId: ctx.session.user.id,
    }),
  ]);
  return {
    ...(row as AdmissionLeadFollowupRecord),
    crmEvents: [createdEvent],
    nextFollowUpAt,
    idempotentReplay: false,
  };
}

export async function completeFollowup(input: unknown): Promise<FollowupMutationResult> {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  const data = parseOrThrow(admissionLeadFollowupCompleteSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: rpcPayload, error: rpcError } = await supabase.rpc(
    "admissions_crm_complete_followup",
    {
      p_followup_id: data.id,
      p_outcome: data.outcome ?? null,
      p_remarks: data.remarks ?? null,
    },
  );
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const followup = payload.followup as AdmissionLeadFollowupRecord;
    const staffName = (payload.staff_name as string | null | undefined) ?? null;
    const crmEvent = (payload.crm_event as AdmissionLeadCrmEvent | null | undefined) ?? null;
    return {
      ...followup,
      created_by_name: staffName,
      crmEvents: crmEvent ? [crmEvent] : [],
      nextFollowUpAt: (payload.next_follow_up_at as string | null | undefined) ?? null,
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Follow-up was not found.",
      conflictMessage: "Follow-up conflict.",
      logContext: "Admissions complete follow-up RPC failed",
    });
  }

  const { data: existing, error: existingError } = await supabase
    .from("admission_lead_followups")
    .select("lead_id")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (existingError) throw new AppError("INTERNAL_ERROR");
  if (!existing) throw new AppError("NOT_FOUND", "Follow-up was not found.");
  await assertCanMutateLead(supabase, ctx, existing.lead_id as string);

  const { data: row, error } = await supabase.rpc("admissions_complete_lead_followup", {
    p_followup_id: data.id,
    p_outcome: data.outcome,
    p_remarks: data.remarks,
  });
  if (error) mapRpcError(error);

  await audit(ctx.session, "FOLLOWUP_COMPLETED", data.id, null, {
    outcome: data.outcome,
  });
  const completedRow = row as AdmissionLeadFollowupRecord;
  const ev = await recordRequiredCrmEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: completedRow.lead_id,
    eventType: "FOLLOW_UP_COMPLETED",
    performedBy: ctx.session.user.id,
    followupId: data.id,
    toValue: data.outcome ?? null,
    remarks: data.remarks ?? null,
  });
  const nextFollowUpAt = await syncLeadNextFollowUpAt(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: completedRow.lead_id,
    actorUserId: ctx.session.user.id,
  });
  return {
    ...completedRow,
    crmEvents: [ev],
    nextFollowUpAt,
    idempotentReplay: false,
  };
}

export async function rescheduleFollowup(
  input: unknown,
  clientInstitutionId: string,
): Promise<FollowupMutationResult> {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadFollowupRescheduleSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const dueAt = new Date(data.dueAt).toISOString();

  const { data: rpcPayload, error: rpcError } = await supabase.rpc(
    "admissions_crm_reschedule_followup",
    {
      p_followup_id: data.id,
      p_due_at: dueAt,
    },
  );
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const followup = payload.followup as AdmissionLeadFollowupRecord;
    const crmEvent = (payload.crm_event as AdmissionLeadCrmEvent | null | undefined) ?? null;
    return {
      ...followup,
      crmEvents: crmEvent ? [crmEvent] : [],
      nextFollowUpAt: (payload.next_follow_up_at as string | null | undefined) ?? null,
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Follow-up was not found.",
      conflictMessage: "Follow-up conflict.",
      logContext: "Admissions reschedule follow-up RPC failed",
    });
  }

  const { data: before, error: beforeError } = await supabase
    .from("admission_lead_followups")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Follow-up was not found.");
  if (before.status !== "OPEN") {
    throw new AppError("VALIDATION_ERROR", "Only open follow-ups can be rescheduled.");
  }
  await assertCanMutateLead(supabase, ctx, before.lead_id as string);

  const { data: row, error } = await supabase
    .from("admission_lead_followups")
    .update({ due_at: dueAt, updated_by: ctx.session.user.id, updated_at: new Date().toISOString() })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to reschedule follow-up.");

  await audit(ctx.session, "FOLLOWUP_RESCHEDULED", row!.id, { due_at: before.due_at }, {
    due_at: dueAt,
  });
  await recordCrmEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: before.lead_id,
    eventType: "FOLLOW_UP_RESCHEDULED",
    performedBy: ctx.session.user.id,
    followupId: row!.id,
    fromValue: before.due_at,
    toValue: dueAt,
  });
  const nextFollowUpAt = await syncLeadNextFollowUpAt(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: before.lead_id,
    actorUserId: ctx.session.user.id,
  });
  return {
    ...(row as AdmissionLeadFollowupRecord),
    nextFollowUpAt,
  };
}

export async function cancelFollowup(
  input: unknown,
  clientInstitutionId: string,
): Promise<FollowupMutationResult> {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadFollowupCancelSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: rpcPayload, error: rpcError } = await supabase.rpc(
    "admissions_crm_cancel_followup",
    {
      p_followup_id: data.id,
      p_reason: data.reason,
    },
  );
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const followup = payload.followup as AdmissionLeadFollowupRecord;
    const crmEvent = (payload.crm_event as AdmissionLeadCrmEvent | null | undefined) ?? null;
    return {
      ...followup,
      crmEvents: crmEvent ? [crmEvent] : [],
      nextFollowUpAt: (payload.next_follow_up_at as string | null | undefined) ?? null,
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Follow-up was not found.",
      conflictMessage: "Follow-up conflict.",
      logContext: "Admissions cancel follow-up RPC failed",
    });
  }

  const { data: before, error: beforeError } = await supabase
    .from("admission_lead_followups")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Follow-up was not found.");
  if (before.status !== "OPEN") {
    throw new AppError("VALIDATION_ERROR", "Only open follow-ups can be cancelled.");
  }
  await assertCanMutateLead(supabase, ctx, before.lead_id as string);

  const { data: row, error } = await supabase
    .from("admission_lead_followups")
    .update({
      status: "CANCELLED",
      cancelled_at: new Date().toISOString(),
      cancelled_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
      updated_at: new Date().toISOString(),
      outcome: data.reason,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to cancel follow-up.");

  await audit(ctx.session, "FOLLOWUP_CANCELLED", row!.id, null, { reason: data.reason });
  const ev = await recordRequiredCrmEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: before.lead_id,
    eventType: "FOLLOW_UP_CANCELLED",
    performedBy: ctx.session.user.id,
    followupId: row!.id,
    remarks: data.reason,
  });
  const nextFollowUpAt = await syncLeadNextFollowUpAt(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: before.lead_id,
    actorUserId: ctx.session.user.id,
  });
  return {
    ...(row as AdmissionLeadFollowupRecord),
    crmEvents: [ev],
    nextFollowUpAt,
  };
}

export async function listLeadFollowupsRecords(leadId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  await assertCanMutateLead(supabase, ctx, leadId);
  const { data, error } = await supabase
    .from("admission_lead_followups")
    .select("*, users!admission_lead_followups_created_by_fkey ( full_name )")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .order("due_at", { ascending: false, nullsFirst: false })
    .order("occurred_at", { ascending: false })
    .limit(200);
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => {
    const user = one(row.users as { full_name: string } | { full_name: string }[] | null);
    const { users: _u, ...rest } = row as Record<string, unknown>;
    return {
      ...(rest as AdmissionLeadFollowupRecord),
      created_by_name: user?.full_name ?? null,
    };
  });
}

/**
 * Lists scheduled follow-ups with bucket (today/overdue/upcoming/completed) and
 * scope (mine/team) filters. Overdue = status OPEN and due_at < now; completed
 * follow-ups are never considered overdue.
 */
export async function listFollowups(input: unknown, leadIds?: string[] | null) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionWorkQueueQuerySchema, input);
  if (query.scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  if (leadIds && leadIds.length === 0) return [];
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let request = supabase
    .from("admission_lead_followups")
    .select(FOLLOWUP_SELECT)
    .eq("institution_id", institutionId)
    .is("admission_leads.deleted_at", null);
  if (leadIds && leadIds.length > 0) request = request.in("lead_id", [...new Set(leadIds)]);

  if (query.scope === "MY") {
    request = request.eq("admission_leads.assigned_to_user_id", ctx.session.user.id);
  } else if (query.counsellorId) {
    request = request.eq("admission_leads.assigned_to_user_id", query.counsellorId);
  }
  if (query.programmeId) {
    request = request.eq("admission_leads.programme_id", query.programmeId);
  }

  const now = new Date();
  const todayStart = startOfUtcDay(query.date ? new Date(query.date) : now).toISOString();
  const todayEnd = endOfUtcDay(query.date ? new Date(query.date) : now).toISOString();

  if (query.bucket === "COMPLETED") {
    request = request.eq("status", "COMPLETED").order("completed_at", { ascending: false });
  } else if (query.bucket === "OVERDUE") {
    request = request
      .eq("status", "OPEN")
      .not("due_at", "is", null)
      .lt("due_at", now.toISOString())
      .order("due_at", { ascending: true });
  } else if (query.bucket === "UPCOMING") {
    request = request
      .eq("status", "OPEN")
      .not("due_at", "is", null)
      .gt("due_at", todayEnd)
      .order("due_at", { ascending: true });
  } else {
    request = request
      .eq("status", "OPEN")
      .not("due_at", "is", null)
      .gte("due_at", todayStart)
      .lte("due_at", todayEnd)
      .order("due_at", { ascending: true });
  }

  const { data, error } = await request.limit(500);
  if (error) {
    logger.error("Admissions follow-up list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => mapFollowupRow(row as Record<string, unknown>));
}

const FOLLOWUP_WORK_QUEUE_COUNT_SELECT =
  "id, admission_leads!admission_lead_followups_lead_id_fkey!inner ( assigned_to_user_id, programme_id, deleted_at )";

export type FollowupWorkQueueBucketCounts = {
  TODAY: number;
  OVERDUE: number;
  UPCOMING: number;
  COMPLETED: number;
};

function emptyFollowupBuckets(): FollowupWorkQueueBucketCounts {
  return { TODAY: 0, OVERDUE: 0, UPCOMING: 0, COMPLETED: 0 };
}

function parseFollowupBucketPayload(data: unknown): FollowupWorkQueueBucketCounts | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const row = data as Record<string, unknown>;
  const read = (key: keyof FollowupWorkQueueBucketCounts) => {
    const value = Number(row[key] ?? 0);
    return Number.isFinite(value) ? value : 0;
  };
  return {
    TODAY: read("TODAY"),
    OVERDUE: read("OVERDUE"),
    UPCOMING: read("UPCOMING"),
    COMPLETED: read("COMPLETED"),
  };
}

export async function countFollowupWorkQueueBuckets(
  input: {
    scope: "MY" | "TEAM";
    counsellorId?: string;
    programmeId?: string;
    date?: string;
  },
  leadIds?: string[] | null,
): Promise<FollowupWorkQueueBucketCounts> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (input.scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  if (leadIds && leadIds.length === 0) return emptyFollowupBuckets();

  const now = new Date();
  const targetDay = input.date ? new Date(input.date) : now;
  const todayStart = startOfUtcDay(targetDay).toISOString();
  const todayEnd = endOfUtcDay(targetDay).toISOString();
  const counsellorId = input.counsellorId ? parseUuid(input.counsellorId) : null;
  const programmeId = input.programmeId ? parseUuid(input.programmeId) : null;
  if (input.counsellorId && !counsellorId) {
    throw new AppError("VALIDATION_ERROR", "Select a valid counsellor.");
  }
  if (input.programmeId && !programmeId) {
    throw new AppError("VALIDATION_ERROR", "Select a valid programme.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("admissions_count_followup_work_queue_buckets", {
    p_scope: input.scope,
    p_counsellor_id: counsellorId,
    p_programme_id: programmeId,
    p_now: now.toISOString(),
    p_today_start: todayStart,
    p_today_end: todayEnd,
    p_lead_ids: leadIds && leadIds.length > 0 ? [...new Set(leadIds)] : null,
  });
  if (!error) {
    const payload = typeof data === "string" ? JSON.parse(data) : data;
    const parsed = parseFollowupBucketPayload(payload);
    if (parsed) return parsed;
  }
  if (error && !isMissingCrmRpcError(error)) {
    logger.error("Admissions follow-up work-queue bucket RPC failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const buckets = ["TODAY", "OVERDUE", "UPCOMING", "COMPLETED"] as const;
  const counts = emptyFollowupBuckets();
  for (const bucket of buckets) {
    counts[bucket] = await countFollowupsForWorkQueueLegacy(
      { ...input, bucket },
      leadIds,
    );
  }
  return counts;
}

export async function countFollowupsForWorkQueue(input: unknown, leadIds?: string[] | null): Promise<number> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionWorkQueueQuerySchema, input);
  if (query.scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  if (leadIds && leadIds.length === 0) return 0;
  const buckets = await countFollowupWorkQueueBuckets(
    {
      scope: query.scope,
      counsellorId: query.counsellorId,
      programmeId: query.programmeId,
      date: query.date,
    },
    leadIds,
  );
  return buckets[query.bucket] ?? 0;
}

async function countFollowupsForWorkQueueLegacy(
  input: unknown,
  leadIds?: string[] | null,
): Promise<number> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionWorkQueueQuerySchema, input);
  if (query.scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  if (leadIds && leadIds.length === 0) return 0;
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let request = supabase
    .from("admission_lead_followups")
    .select(FOLLOWUP_WORK_QUEUE_COUNT_SELECT, { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .is("admission_leads.deleted_at", null);
  if (leadIds && leadIds.length > 0) request = request.in("lead_id", [...new Set(leadIds)]);

  if (query.scope === "MY") {
    request = request.eq("admission_leads.assigned_to_user_id", ctx.session.user.id);
  } else if (query.counsellorId) {
    request = request.eq("admission_leads.assigned_to_user_id", query.counsellorId);
  }
  if (query.programmeId) {
    request = request.eq("admission_leads.programme_id", query.programmeId);
  }

  const now = new Date();
  const todayStart = startOfUtcDay(query.date ? new Date(query.date) : now).toISOString();
  const todayEnd = endOfUtcDay(query.date ? new Date(query.date) : now).toISOString();

  if (query.bucket === "COMPLETED") {
    request = request.eq("status", "COMPLETED");
  } else if (query.bucket === "OVERDUE") {
    request = request
      .eq("status", "OPEN")
      .not("due_at", "is", null)
      .lt("due_at", now.toISOString());
  } else if (query.bucket === "UPCOMING") {
    request = request
      .eq("status", "OPEN")
      .not("due_at", "is", null)
      .gt("due_at", todayEnd);
  } else {
    request = request
      .eq("status", "OPEN")
      .not("due_at", "is", null)
      .gte("due_at", todayStart)
      .lte("due_at", todayEnd);
  }

  const { count, error } = await request;
  if (error) {
    logger.error("Admissions follow-up work-queue count failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return count ?? 0;
}

export async function getFollowupWorkQueueCounts(scope: "MY" | "TEAM", counsellorId?: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  return countFollowupWorkQueueBuckets(counsellorId ? { scope, counsellorId } : { scope });
}
