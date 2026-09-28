import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionLeadCallLogSchema,
  admissionLeadCallsListForLeadSchema,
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
import { recordCrmEvent } from "@/server/services/admissions/crm-events";
import type { AdmissionLeadCall } from "@/types/admissions";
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
  admission_leads!inner ( lead_number, first_name, middle_name, last_name, assigned_to_user_id, programme_id )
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
  };
}

/**
 * Logs a call outcome for a lead. CALLBACK_REQUESTED does NOT automatically
 * create a follow-up — callers must opt in via createFollowupAfterCall.
 */
export async function logCall(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsCrmWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadCallLogSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("id, status")
    .eq("id", data.leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");

  const calledAt = data.calledAt ? new Date(data.calledAt).toISOString() : new Date().toISOString();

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

  await audit(ctx.session, "LEAD_CALL_LOGGED", row!.id, {
    lead_id: data.leadId,
    outcome: data.outcome,
  });
  await recordCrmEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: data.leadId,
    eventType: "CALL_LOGGED",
    performedBy: ctx.session.user.id,
    callId: row!.id,
    toValue: data.outcome,
    remarks: data.remarks ?? null,
  });

  let createdFollowupId: string | null = null;
  if (data.createFollowupAfterCall && data.followupDueAt) {
    const { createScheduledFollowup } = await import("@/server/services/admissions/lead-followups");
    const followup = await createScheduledFollowup(
      {
        leadId: data.leadId,
        followUpType: "CALL",
        summary: data.followupSummary || `Callback for lead ${data.leadId}`,
        dueAt: data.followupDueAt,
      },
      clientInstitutionId,
    );
    createdFollowupId = followup.id;
  }

  return { ...(row as AdmissionLeadCall), createdFollowupId };
}

export async function listCallsForLead(input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const { leadId } = parseOrThrow(admissionLeadCallsListForLeadSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_lead_calls")
    .select("*, users!admission_lead_calls_staff_user_id_fkey ( full_name )")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .order("called_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => {
    const staff = one(row.users as { full_name: string } | { full_name: string }[] | null);
    const { users: _u, ...rest } = row as Record<string, unknown>;
    return { ...(rest as AdmissionLeadCall), staff_name: staff?.full_name ?? null };
  });
}

export async function listCalls(input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionWorkQueueQuerySchema, input);
  if (query.scope === "TEAM" && !ctx.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "You do not have permission to view team work.");
  }
  const supabase = await createAuthenticatedServerClient();

  let request = supabase
    .from("admission_lead_calls")
    .select(CALL_SELECT)
    .eq("institution_id", ctx.session.user.institution_id)
    .order("called_at", { ascending: false });

  if (query.scope === "MY") {
    request = request.eq("staff_user_id", ctx.session.user.id);
  } else if (query.counsellorId) {
    request = request.eq("staff_user_id", query.counsellorId);
  }
  if (query.programmeId) {
    request = request.eq("admission_leads.programme_id", query.programmeId);
  }
  if (query.status && query.status !== "ALL") {
    request = request.eq("outcome", query.status);
  }

  const { data, error } = await request;
  if (error) {
    logger.error("Admissions call list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => mapCallRow(row as Record<string, unknown>));
}
