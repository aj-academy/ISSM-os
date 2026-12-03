import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AdmissionCrmTask,
  AdmissionLeadAssignmentEvent,
  AdmissionLeadCall,
  AdmissionLeadFollowupRecord,
} from "@/types/admissions";

/**
 * Durable, queryable CRM timeline events for a lead. These back both the
 * Lead 360 "Activity timeline" and the Follow-up MIS report — unlike the
 * generic audit log, these rows are scoped by institution + lead and are
 * safe to read directly with RLS (admission_lead_crm_events, see
 * supabase/migrations/20260926130000_admissions_mis_reporting.sql).
 */
export const ADMISSION_LEAD_CRM_EVENT_TYPES = [
  "FOLLOW_UP_CREATED",
  "FOLLOW_UP_RESCHEDULED",
  "FOLLOW_UP_COMPLETED",
  "FOLLOW_UP_CANCELLED",
  "CALL_LOGGED",
  "TASK_CREATED",
  "TASK_COMPLETED",
  "TASK_CANCELLED",
  "LEAD_RECEIVED",
  "LEAD_IMPORTED",
  "LEAD_CREATED_FROM_INTEGRATION",
  "INTEGRATION_DUPLICATE",
  "PHONE_ACTION_OPENED",
  "EMAIL_COMPOSE_OPENED",
  "WHATSAPP_OPENED",
  "WHATSAPP_INBOUND_RECEIVED",
  "WHATSAPP_OPT_OUT",
  "NOTE_ADDED",
  "STATUS_CHANGED",
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
] as const;
export type AdmissionLeadCrmEventType = (typeof ADMISSION_LEAD_CRM_EVENT_TYPES)[number];

export type AdmissionLeadCrmEvent = {
  id: string;
  institution_id: string;
  lead_id: string;
  event_type: AdmissionLeadCrmEventType;
  followup_id: string | null;
  call_id: string | null;
  task_id: string | null;
  from_value: string | null;
  to_value: string | null;
  remarks: string | null;
  performed_by: string | null;
  performed_at: string;
  performed_by_name?: string | null;
};

type RecordCrmEventInput = {
  institutionId: string;
  leadId: string;
  eventType: AdmissionLeadCrmEventType;
  performedBy: string;
  followupId?: string | null;
  callId?: string | null;
  taskId?: string | null;
  fromValue?: string | null;
  toValue?: string | null;
  remarks?: string | null;
};

type SupabaseClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

/**
 * Records a durable CRM timeline event. Best-effort: the primary mutation
 * (follow-up/call/task write) has already succeeded by the time this runs,
 * so a failure here is logged but never thrown back to the caller.
 */
export async function recordCrmEvent(
  supabase: SupabaseClient,
  input: RecordCrmEventInput,
): Promise<void> {
  const { error } = await supabase.from("admission_lead_crm_events").insert({
    institution_id: input.institutionId,
    lead_id: input.leadId,
    event_type: input.eventType,
    followup_id: input.followupId ?? null,
    call_id: input.callId ?? null,
    task_id: input.taskId ?? null,
    from_value: input.fromValue ?? null,
    to_value: input.toValue ?? null,
    remarks: input.remarks ?? null,
    performed_by: input.performedBy,
  });
  if (error) {
    logger.error("Admissions CRM event write failed", { code: error.code ?? "UNKNOWN" });
  }
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function isMissingCrmRpcError(
  error: { message?: string | null; code?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const msg = String(error.message ?? "");
  return /could not find the function|function .* does not exist/i.test(msg);
}

export function throwMappedAdmissionsRpcError(
  error: { message?: string | null; code?: string | null } | null | undefined,
  options: { notFoundMessage: string; conflictMessage: string; logContext: string },
): never {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN") || error?.code === "42501") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", options.notFoundMessage);
  }
  if (message.includes("ADMISSIONS_CONFLICT") || error?.code === "23505") {
    throw new AppError("CONFLICT", options.conflictMessage);
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^.*ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error(options.logContext, { code: error?.code ?? "UNKNOWN" });
  if (error?.code === "57014") {
    throw new AppError(
      "INTERNAL_ERROR",
      "The database timed out before completing the save. Your activity was not confirmed; please retry.",
    );
  }
  throw new AppError("INTERNAL_ERROR");
}

/**
 * Strict CRM event writer used by fallback mutation paths when DB transactional RPCs
 * are unavailable. Throws if persistence fails so callers never emit false success.
 */
export async function recordRequiredCrmEvent(
  supabase: SupabaseClient,
  input: RecordCrmEventInput & { clientRequestId?: string | null },
): Promise<AdmissionLeadCrmEvent> {
  const { data, error } = await supabase
    .from("admission_lead_crm_events")
    .insert({
      institution_id: input.institutionId,
      lead_id: input.leadId,
      event_type: input.eventType,
      followup_id: input.followupId ?? null,
      call_id: input.callId ?? null,
      task_id: input.taskId ?? null,
      from_value: input.fromValue ?? null,
      to_value: input.toValue ?? null,
      remarks: input.remarks ?? null,
      performed_by: input.performedBy,
      ...(input.clientRequestId ? { client_request_id: input.clientRequestId } : {}),
    })
    .select("*")
    .single();
  if (error || !data) {
    logger.error("Admissions required CRM event write failed", { code: error?.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to record CRM activity timeline event.");
  }
  return data as AdmissionLeadCrmEvent;
}

export type LeadCrmSnapshot = {
  followups: AdmissionLeadFollowupRecord[];
  calls: AdmissionLeadCall[];
  tasks: AdmissionCrmTask[];
  crmEvents: AdmissionLeadCrmEvent[];
  assignmentEvents: AdmissionLeadAssignmentEvent[];
};

/**
 * Fetches follow-ups, calls, tasks, CRM timeline events, and assignment history
 * in a single RPC round-trip. Returns null only when the RPC does not exist yet
 * (pre-migration environments) so callers can fall back to individual queries.
 */
export async function getLeadCrmSnapshot(
  leadId: string,
  options?: { eventLimit?: number; supabase?: SupabaseClient },
): Promise<LeadCrmSnapshot | null> {
  const ctx = await requireAdmissionsUser();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(leadId)) {
    throw new AppError("NOT_FOUND", "Lead was not found.");
  }
  const supabase = options?.supabase ?? (await createAuthenticatedServerClient());
  const eventLimit = Math.min(Math.max(options?.eventLimit ?? 100, 1), 500);
  const { data, error } = await supabase.rpc("get_lead_crm_snapshot", {
    p_lead_id: leadId,
    p_event_limit: eventLimit,
  });
  if (error) {
    if (isMissingCrmRpcError(error)) return null;
    throwMappedAdmissionsRpcError(error, {
      notFoundMessage: "Lead was not found.",
      conflictMessage: "Lead conflict.",
      logContext: "Admissions lead CRM snapshot RPC failed",
    });
  }
  const raw = (data ?? {}) as Record<string, unknown>;
  void ctx;
  return {
    followups: Array.isArray(raw.followups) ? (raw.followups as AdmissionLeadFollowupRecord[]) : [],
    calls: Array.isArray(raw.calls) ? (raw.calls as AdmissionLeadCall[]) : [],
    tasks: Array.isArray(raw.tasks) ? (raw.tasks as AdmissionCrmTask[]) : [],
    crmEvents: Array.isArray(raw.crm_events) ? (raw.crm_events as AdmissionLeadCrmEvent[]) : [],
    assignmentEvents: Array.isArray(raw.assignment_events)
      ? (raw.assignment_events as AdmissionLeadAssignmentEvent[])
      : [],
  };
}

/** Provider receipt summary for Lead 360 — no payloads, credentials or tokens. */
export type AdmissionLeadIntakeReceiptSummary = {
  id: string;
  provider: string;
  integration_id: string | null;
  external_lead_id: string | null;
  form_or_campaign: string | null;
  result: string;
  received_at: string;
  processed_at: string | null;
  attempt_number: number;
  relation: "CREATED" | "DUPLICATE";
};

/**
 * Intake receipts that created this lead or matched it as a duplicate.
 * Readable only by lead-ops managers (RLS on the intake events table);
 * other roles get an empty list.
 */
export async function listIntakeReceiptsForLead(
  leadId: string,
): Promise<AdmissionLeadIntakeReceiptSummary[]> {
  const ctx = await requireAdmissionsUser();
  if (!ctx.canManageLeadOps) return [];
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(leadId)) return [];
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_integration_intake_events")
    .select(
      "id, provider, integration_id, external_lead_id, form_or_campaign, result, received_at, processed_at, attempt_number, lead_id",
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .or(`lead_id.eq.${leadId},existing_lead_id.eq.${leadId}`)
    .order("received_at", { ascending: false })
    .limit(50);
  if (error) {
    logger.warn("Lead intake receipts lookup failed", { code: error.code ?? "UNKNOWN" });
    return [];
  }
  return (data ?? []).map((row) => ({
    id: row.id as string,
    provider: row.provider as string,
    integration_id: (row.integration_id as string | null) ?? null,
    external_lead_id: (row.external_lead_id as string | null) ?? null,
    form_or_campaign: (row.form_or_campaign as string | null) ?? null,
    result: row.result as string,
    received_at: row.received_at as string,
    processed_at: (row.processed_at as string | null) ?? null,
    attempt_number: Number(row.attempt_number ?? 0),
    relation: row.lead_id === leadId ? "CREATED" : "DUPLICATE",
  }));
}

/** Lists durable CRM events for a lead, newest first, for the Lead 360 timeline. */
export async function listCrmEvents(
  leadId: string,
  options?: { limit?: number },
): Promise<AdmissionLeadCrmEvent[]> {
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const limit = Math.min(Math.max(options?.limit ?? 100, 1), 500);
  const { data, error } = await supabase
    .from("admission_lead_crm_events")
    .select("*, users!admission_lead_crm_events_performed_by_fkey ( full_name )")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .order("performed_at", { ascending: false })
    .limit(limit);
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => {
    const user = one(row.users as { full_name: string } | { full_name: string }[] | null);
    const { users: _u, ...rest } = row as Record<string, unknown>;
    return {
      ...(rest as AdmissionLeadCrmEvent),
      performed_by_name: user?.full_name ?? null,
    };
  });
}
