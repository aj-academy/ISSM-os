import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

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

/** Lists durable CRM events for a lead, newest first, for the Lead 360 timeline. */
export async function listCrmEvents(leadId: string): Promise<AdmissionLeadCrmEvent[]> {
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_lead_crm_events")
    .select("*, users!admission_lead_crm_events_performed_by_fkey ( full_name )")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .order("performed_at", { ascending: false });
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
