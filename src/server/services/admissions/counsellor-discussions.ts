import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionCounsellorDiscussionSaveSchema,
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
  AdmissionApplicationCounsellorPanel,
  AdmissionCounsellorDiscussion,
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

function mapDiscussion(row: Record<string, unknown>): AdmissionCounsellorDiscussion {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    application_id: String(row.application_id),
    status: row.status as AdmissionCounsellorDiscussion["status"],
    scheduled_at: (row.scheduled_at as string | null) ?? null,
    meeting_mode: (row.meeting_mode as AdmissionCounsellorDiscussion["meeting_mode"]) ?? null,
    meeting_link: (row.meeting_link as string | null) ?? null,
    meeting_venue: (row.meeting_venue as string | null) ?? null,
    interest_level: (row.interest_level as string | null) ?? null,
    concerns: (row.concerns as string | null) ?? null,
    recommendation: (row.recommendation as string | null) ?? null,
    next_action_notes: (row.next_action_notes as string | null) ?? null,
    remarks: (row.remarks as string | null) ?? null,
    discussed_by: (row.discussed_by as string | null) ?? null,
    discussed_at: (row.discussed_at as string | null) ?? null,
    revision: Number(row.revision ?? 1),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

async function emitDiscussionEvent(input: {
  institutionId: string;
  eventType: "COUNSELLOR_DISCUSSION_SCHEDULED" | "COUNSELLOR_DISCUSSION_RESCHEDULED";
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
      p_aggregate_type: "ADMISSION_COUNSELLOR_DISCUSSION",
      p_aggregate_id: input.discussionId,
      p_event_key: input.eventKey,
      p_payload: {
        application_id: input.applicationId,
        counsellor_discussion_id: input.discussionId,
        scheduled_at: input.scheduledAt,
      },
    });
  } catch {
    logger.warn("Counsellor discussion domain event emit skipped", { eventType: input.eventType });
  }
}

export async function getApplicationCounsellorPanel(
  applicationId: string,
): Promise<AdmissionApplicationCounsellorPanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_counsellor_discussions")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("application_id", applicationId)
    .maybeSingle();
  if (error) {
    logger.error("Counsellor discussion load failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return { discussion: data ? mapDiscussion(data as Record<string, unknown>) : null };
}

export async function saveCounsellorDiscussion(
  input: unknown,
  institutionId: string,
): Promise<{ id: string }> {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  if (ctx.session.user.institution_id !== institutionId) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const payload = parseOrThrow(admissionCounsellorDiscussionSaveSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const userId = ctx.session.user.id;

  const { data: application } = await supabase
    .from("admission_applications")
    .select("id")
    .eq("id", payload.applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const { data: existing, error: existingError } = await supabase
    .from("admission_counsellor_discussions")
    .select("id, revision, status, scheduled_at")
    .eq("institution_id", institutionId)
    .eq("application_id", payload.applicationId)
    .maybeSingle();
  if (existingError) throw new AppError("INTERNAL_ERROR");

  if (existing?.status === "COMPLETED" && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Counsellor discussion is already completed.");
  }
  if (existing?.status === "CANCELLED" && !payload.scheduledAt?.trim() && !payload.complete) {
    throw new AppError("VALIDATION_ERROR", "Cancelled counsellor discussion cannot be edited.");
  }

  const scheduledAtRaw = payload.scheduledAt?.trim() || null;
  const scheduledAt =
    scheduledAtRaw && Number.isFinite(Date.parse(scheduledAtRaw))
      ? new Date(scheduledAtRaw).toISOString()
      : null;

  const base = {
    interest_level: payload.interestLevel?.trim() || null,
    concerns: payload.concerns?.trim() || null,
    recommendation: payload.recommendation?.trim() || null,
    next_action_notes: payload.nextActionNotes?.trim() || null,
    remarks: payload.remarks?.trim() || null,
    meeting_mode: payload.meetingMode ?? null,
    meeting_link: payload.meetingLink?.trim() || null,
    meeting_venue: payload.meetingVenue?.trim() || null,
    updated_by: userId,
  };

  let nextStatus: AdmissionCounsellorDiscussion["status"] = "DRAFT";
  if (payload.cancel) nextStatus = "CANCELLED";
  else if (payload.complete) nextStatus = "COMPLETED";
  else if (scheduledAt) nextStatus = "SCHEDULED";
  else if (existing?.status === "SCHEDULED" && !scheduledAt) nextStatus = "DRAFT";
  else if (existing?.status) nextStatus = existing.status as AdmissionCounsellorDiscussion["status"];

  const schedulePatch: {
    status: AdmissionCounsellorDiscussion["status"];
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
      .from("admission_counsellor_discussions")
      .update(patch)
      .eq("id", existing.id)
      .eq("institution_id", institutionId)
      .select("id, scheduled_at, status")
      .single();
    if (error) {
      logger.error("Counsellor discussion update failed", { code: error.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR");
    }

    if (nextStatus === "SCHEDULED" && scheduledAt) {
      const rescheduled =
        previousScheduledAt != null &&
        Date.parse(previousScheduledAt) !== Date.parse(scheduledAt);
      await emitDiscussionEvent({
        institutionId,
        eventType: rescheduled
          ? "COUNSELLOR_DISCUSSION_RESCHEDULED"
          : "COUNSELLOR_DISCUSSION_SCHEDULED",
        discussionId: data.id as string,
        applicationId: payload.applicationId,
        scheduledAt,
        eventKey: rescheduled
          ? `COUNSELLOR_DISCUSSION_RESCHEDULED:${data.id}:${scheduledAt}`
          : `COUNSELLOR_DISCUSSION_SCHEDULED:${data.id}:${scheduledAt}`,
      });
    }

    await writeAuditLog({
      institutionId,
      actorUserId: userId,
      actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      action: "COUNSELLOR_DISCUSSION_SAVED",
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
    .from("admission_counsellor_discussions")
    .insert(insert)
    .select("id, scheduled_at, status")
    .single();
  if (error) {
    logger.error("Counsellor discussion insert failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  if (nextStatus === "SCHEDULED" && scheduledAt) {
    await emitDiscussionEvent({
      institutionId,
      eventType: "COUNSELLOR_DISCUSSION_SCHEDULED",
      discussionId: data.id as string,
      applicationId: payload.applicationId,
      scheduledAt,
      eventKey: `COUNSELLOR_DISCUSSION_SCHEDULED:${data.id}:${scheduledAt}`,
    });
  }

  await writeAuditLog({
    institutionId,
    actorUserId: userId,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "COUNSELLOR_DISCUSSION_SAVED",
    entityType: "ADMISSION_APPLICATION",
    entityId: payload.applicationId,
    after: { discussion_id: data.id, status: nextStatus, scheduled_at: scheduledAt },
  });
  return { id: data.id as string };
}
