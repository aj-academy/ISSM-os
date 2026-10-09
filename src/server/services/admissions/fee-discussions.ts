import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionFeeDiscussionSaveSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsApplicationsWriter,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type {
  AdmissionApplicationFeePanel,
  AdmissionFeeDiscussion,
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

function mapDiscussion(row: Record<string, unknown>): AdmissionFeeDiscussion {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    application_id: String(row.application_id),
    status: row.status as AdmissionFeeDiscussion["status"],
    scheduled_at: (row.scheduled_at as string | null) ?? null,
    meeting_mode: (row.meeting_mode as AdmissionFeeDiscussion["meeting_mode"]) ?? null,
    meeting_link: (row.meeting_link as string | null) ?? null,
    meeting_venue: (row.meeting_venue as string | null) ?? null,
    proposed_amount:
      row.proposed_amount == null || row.proposed_amount === ""
        ? null
        : Number(row.proposed_amount),
    agreed_amount:
      row.agreed_amount == null || row.agreed_amount === "" ? null : Number(row.agreed_amount),
    currency_code: String(row.currency_code ?? "INR"),
    scholarship_notes: (row.scholarship_notes as string | null) ?? null,
    payment_plan_notes: (row.payment_plan_notes as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null,
    discussed_by: (row.discussed_by as string | null) ?? null,
    discussed_at: (row.discussed_at as string | null) ?? null,
    revision: Number(row.revision ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function emitFeeDiscussionEvent(input: {
  institutionId: string;
  eventType: "FEE_DISCUSSION_SCHEDULED" | "FEE_DISCUSSION_RESCHEDULED";
  discussionId: string;
  applicationId: string;
  scheduledAt: string;
  eventKey: string;
}) {
  const service = createServiceRoleClient();
  try {
    await service.rpc("admissions_emit_domain_event", {
      p_institution_id: input.institutionId,
      p_event_type: input.eventType,
      p_aggregate_type: "ADMISSION_FEE_DISCUSSION",
      p_aggregate_id: input.discussionId,
      p_event_key: input.eventKey,
      p_payload: {
        application_id: input.applicationId,
        fee_discussion_id: input.discussionId,
        scheduled_at: input.scheduledAt,
      },
    });
  } catch {
    logger.warn("Fee discussion domain event emit skipped", { eventType: input.eventType });
  }
}

export async function getApplicationFeePanel(
  applicationId: string,
): Promise<AdmissionApplicationFeePanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_fee_discussions")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("application_id", applicationId)
    .maybeSingle();
  if (error) {
    logger.error("Fee discussion load failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return { discussion: data ? mapDiscussion(data as Record<string, unknown>) : null };
}

export async function saveFeeDiscussion(
  input: unknown,
  institutionId: string,
): Promise<{ id: string }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  if (ctx.session.user.institution_id !== institutionId) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const payload = parseOrThrow(admissionFeeDiscussionSaveSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const userId = ctx.session.user.id;

  const { data: selection, error: selectionError } = await supabase
    .from("admission_selection_decisions")
    .select("decision")
    .eq("institution_id", institutionId)
    .eq("application_id", payload.applicationId)
    .maybeSingle();
  if (selectionError) throw new AppError("INTERNAL_ERROR");
  if (selection?.decision !== "SELECTED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Fee discussion requires a SELECTED selection decision.",
    );
  }

  const { data: existing, error: existingError } = await supabase
    .from("admission_fee_discussions")
    .select("id, revision, status, scheduled_at")
    .eq("institution_id", institutionId)
    .eq("application_id", payload.applicationId)
    .maybeSingle();
  if (existingError) throw new AppError("INTERNAL_ERROR");

  if (existing?.status === "COMPLETED" && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Fee discussion is already completed.");
  }
  if (existing?.status === "CANCELLED" && !payload.scheduledAt?.trim() && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Cancelled fee discussion cannot be edited.");
  }

  const scheduledAtRaw = payload.scheduledAt?.trim() || null;
  const scheduledAt =
    scheduledAtRaw && Number.isFinite(Date.parse(scheduledAtRaw))
      ? new Date(scheduledAtRaw).toISOString()
      : null;

  const base = {
    proposed_amount: payload.proposedAmount ?? null,
    agreed_amount: payload.agreedAmount ?? null,
    currency_code: (payload.currencyCode ?? "INR").toUpperCase(),
    scholarship_notes: payload.scholarshipNotes?.trim() || null,
    payment_plan_notes: payload.paymentPlanNotes?.trim() || null,
    remarks: payload.remarks?.trim() || null,
    meeting_mode: payload.meetingMode ?? null,
    meeting_link: payload.meetingLink?.trim() || null,
    meeting_venue: payload.meetingVenue?.trim() || null,
    updated_by: userId,
  };

  let nextStatus: AdmissionFeeDiscussion["status"] = "DRAFT";
  if (payload.cancel) nextStatus = "CANCELLED";
  else if (payload.complete) nextStatus = "COMPLETED";
  else if (scheduledAt) nextStatus = "SCHEDULED";
  else if (existing?.status === "SCHEDULED" && !scheduledAt) nextStatus = "DRAFT";
  else if (existing?.status) nextStatus = existing.status as AdmissionFeeDiscussion["status"];

  const schedulePatch: {
    status: AdmissionFeeDiscussion["status"];
    scheduled_at: string | null;
    discussed_by?: string;
    discussed_at?: string;
  } =
    nextStatus === "SCHEDULED"
      ? { scheduled_at: scheduledAt, status: "SCHEDULED" }
      : nextStatus === "CANCELLED"
        ? { status: "CANCELLED", scheduled_at: scheduledAt }
        : nextStatus === "COMPLETED"
          ? {
              status: "COMPLETED",
              scheduled_at: scheduledAt,
              discussed_by: userId,
              discussed_at: new Date().toISOString(),
            }
          : { status: "DRAFT", scheduled_at: scheduledAt };

  if (existing) {
    const previousScheduledAt = (existing.scheduled_at as string | null) ?? null;
    const patch = {
      ...base,
      ...schedulePatch,
      revision: Number(existing.revision ?? 1) + 1,
    };
    const { data, error } = await supabase
      .from("admission_fee_discussions")
      .update(patch)
      .eq("id", existing.id)
      .eq("institution_id", institutionId)
      .select("id, scheduled_at, status")
      .single();
    if (error) {
      logger.error("Fee discussion update failed", { code: error.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }

    if (nextStatus === "SCHEDULED" && scheduledAt) {
      const rescheduled =
        previousScheduledAt != null &&
        Date.parse(previousScheduledAt) !== Date.parse(scheduledAt);
      await emitFeeDiscussionEvent({
        institutionId,
        eventType: rescheduled ? "FEE_DISCUSSION_RESCHEDULED" : "FEE_DISCUSSION_SCHEDULED",
        discussionId: data.id as string,
        applicationId: payload.applicationId,
        scheduledAt,
        eventKey: rescheduled
          ? `FEE_DISCUSSION_RESCHEDULED:${data.id}:${scheduledAt}`
          : `FEE_DISCUSSION_SCHEDULED:${data.id}:${scheduledAt}`,
      });
    }

    await writeAuditLog({
      institutionId,
      actorUserId: userId,
      actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      action: "FEE_DISCUSSION_SAVED",
      entityType: "ADMISSION_APPLICATION",
      entityId: payload.applicationId,
      after: { discussion_id: data.id, status: nextStatus, scheduled_at: scheduledAt },
    });
    return { id: data.id as string };
  }

  const insert = {
    institution_id: institutionId,
    application_id: payload.applicationId,
    ...base,
    ...schedulePatch,
    created_by: userId,
  };
  const { data, error } = await supabase
    .from("admission_fee_discussions")
    .insert(insert)
    .select("id, scheduled_at, status")
    .single();
  if (error) {
    logger.error("Fee discussion insert failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  if (nextStatus === "SCHEDULED" && scheduledAt) {
    await emitFeeDiscussionEvent({
      institutionId,
      eventType: "FEE_DISCUSSION_SCHEDULED",
      discussionId: data.id as string,
      applicationId: payload.applicationId,
      scheduledAt,
      eventKey: `FEE_DISCUSSION_SCHEDULED:${data.id}:${scheduledAt}`,
    });
  }

  await writeAuditLog({
    institutionId,
    actorUserId: userId,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "FEE_DISCUSSION_SAVED",
    entityType: "ADMISSION_APPLICATION",
    entityId: payload.applicationId,
    after: { discussion_id: data.id, status: nextStatus, scheduled_at: scheduledAt },
  });
  return { id: data.id as string };
}
