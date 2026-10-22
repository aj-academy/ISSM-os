import "server-only";

import { createHash } from "node:crypto";
import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import {
  actorCanUseOfficialTemplate,
  officialTemplateMatchesStage,
  assertCanCancelScheduledStudentEmail,
  assertCanScheduleStudentRecordEmail,
  assertCanSendStudentRecordEmail,
  assertCanWriteCustomEmailContent,
  officialStudentEmailTemplateScope,
} from "@/lib/admissions/student-communication-permissions";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import { classifyStudentEmailDuplicate } from "@/lib/admissions/manual-student-email-revalidation";
import {
  resolveStudentEmailSchedule,
  type StudentEmailSendMode,
} from "@/lib/admissions/student-email-schedule";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsUser, type AdmissionsAccessContext } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  cancelStudentRecordEmailJob,
  createManualJob,
} from "@/server/services/admissions/communications/jobs";
import type { AdmissionCommunicationJob } from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

export type StudentRecordEmailStage =
  | "LEAD"
  | "APPLICATION"
  | "MET"
  | "INTERVIEW"
  | "OFFER"
  | "ADMISSION";

export type StudentRecordEmailTemplateOption = {
  id: string;
  code: string | null;
  name: string;
  subject: string;
  bodyPreview: string;
  restricted: boolean;
};

function stableClientRequestId(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(value)) {
    throw new AppError("VALIDATION_ERROR", "A valid client request id is required.", {
      fieldErrors: { clientRequestId: "Refresh and try again." },
    });
  }
  return value;
}

async function assertRecordAccess(
  ctx: AdmissionsAccessContext,
  input: { leadId?: string | null; applicationId?: string | null },
) {
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  if (input.leadId) {
    const { data: lead } = await service
      .from("admission_leads")
      .select("id, assigned_to_user_id, institution_id, email, full_name, status, deleted_at")
      .eq("id", input.leadId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!lead || lead.deleted_at) throw new AppError("NOT_FOUND", "Lead was not found.");
    if (!ctx.canManageLeadOps && lead.assigned_to_user_id !== ctx.session.user.id) {
      throw new AppError("FORBIDDEN", "You can only email students assigned to you.");
    }
    if (!ctx.canManageLeadOps) {
      const campusId = await resolveActorCampusId();
      if (!campusId) {
        throw new AppError("FORBIDDEN", "Your campus assignment is required.");
      }
    }
    return { kind: "LEAD" as const, lead };
  }
  if (input.applicationId) {
    const { data: application } = await service
      .from("admission_applications")
      .select("id, institution_id, application_number, status, applicant_id, campus_id")
      .eq("id", input.applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!application) throw new AppError("NOT_FOUND", "Application was not found.");
    const campusId = await resolveActorCampusId();
    if (!application.campus_id || application.campus_id !== campusId) {
      throw new AppError("FORBIDDEN", "You cannot email an application outside your campus.");
    }
    if (!ctx.canManageLeadOps) {
      const { data: linked } = await service
        .from("admission_leads")
        .select("id, assigned_to_user_id")
        .eq("institution_id", institutionId)
        .eq("converted_application_id", input.applicationId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!linked || linked.assigned_to_user_id !== ctx.session.user.id) {
        throw new AppError("FORBIDDEN", "You can only email students assigned to you.");
      }
    }
    return { kind: "APPLICATION" as const, application };
  }
  throw new AppError("VALIDATION_ERROR", "A lead or application is required.");
}

export async function listStudentRecordEmailTemplates(input: {
  stage: StudentRecordEmailStage;
}): Promise<StudentRecordEmailTemplateOption[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanSendStudentRecordEmail(ctx.studentCommunication);

  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_communication_templates")
    .select("id, code, name, subject, body_text, active, channel")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("channel", "EMAIL")
    .eq("active", true)
    .order("name", { ascending: true });
  if (error) {
    logger.error("listStudentRecordEmailTemplates failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const rows = (data ?? [])
    .map((row) => {
      const code = row.code ? String(row.code) : null;
      const scope = officialStudentEmailTemplateScope(code);
      const restricted = scope !== null;
      return {
        id: String(row.id),
        code,
        name: String(row.name ?? "Template"),
        subject: String(row.subject ?? ""),
        bodyPreview: String(row.body_text ?? "").slice(0, 280),
        restricted,
        scope,
      };
    })
    .filter((row) => {
      if (!officialTemplateMatchesStage(input.stage, row.code)) return false;
      if (!row.scope) return true;
      return actorCanUseOfficialTemplate(row.scope, ctx);
    })
    .map(({ scope: _scope, ...row }) => row);

  return rows;
}

export async function queueStudentRecordEmail(input: {
  leadId?: string | null;
  applicationId?: string | null;
  stage: StudentRecordEmailStage;
  templateId: string;
  mode?: StudentEmailSendMode;
  /** Naive institution-local datetime when mode is SCHEDULE. */
  scheduledFor?: string | null;
  clientRequestId: string;
  /** Wave 1: rejected unless canWriteCustomEmailContent. */
  customSubject?: string | null;
  customBody?: string | null;
}): Promise<{ job: AdmissionCommunicationJob; mode: "SEND_NOW" | "SCHEDULED" }> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanSendStudentRecordEmail(ctx.studentCommunication);

  const clientRequestId = stableClientRequestId(input.clientRequestId);
  const customSubject = (input.customSubject ?? "").trim();
  const customBody = (input.customBody ?? "").trim();
  if (customSubject || customBody) {
    assertCanWriteCustomEmailContent(ctx.studentCommunication);
  }

  const mode: StudentEmailSendMode = input.mode === "SCHEDULE" ? "SCHEDULE" : "SEND_NOW";
  const timeZone = await getInstitutionTimezone(ctx.session.user.institution_id);
  const scheduleIso = resolveStudentEmailSchedule({
    mode,
    civilDateTime: input.scheduledFor,
    timeZone,
  });
  if (scheduleIso) {
    assertCanScheduleStudentRecordEmail(ctx.studentCommunication);
  }

  await assertRecordAccess(ctx, {
    leadId: input.leadId,
    applicationId: input.applicationId,
  });

  if (!input.leadId && !input.applicationId) {
    throw new AppError("VALIDATION_ERROR", "A lead or application is required.");
  }
  if (input.leadId && input.applicationId) {
    // Prefer application recipient when both are known (converted journey).
  }

  const service = createServiceRoleClient();
  const { data: template } = await service
    .from("admission_communication_templates")
    .select("id, code, channel, active")
    .eq("id", input.templateId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!template || !template.active || template.channel !== "EMAIL") {
    throw new AppError("NOT_FOUND", "Active email template was not found.");
  }
  const templateCode = template.code ? String(template.code) : null;
  const scope = officialStudentEmailTemplateScope(templateCode);
  if (!officialTemplateMatchesStage(input.stage, templateCode)) {
    throw new AppError("FORBIDDEN", "This template is not available for the current stage.");
  }
  if (scope && !actorCanUseOfficialTemplate(scope, ctx)) {
    throw new AppError("FORBIDDEN", "This official template requires elevated Admissions permission.");
  }

  const duplicateSince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const duplicateSelect =
    "id, status, trigger_source, idempotency_key, created_by_user_id, created_at";
  let openQuery = service
    .from("admission_communication_jobs")
    .select(duplicateSelect)
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("template_id", input.templateId)
    .in("status", ["PENDING", "PROCESSING"])
    .limit(50);
  let recentWorkflowQuery = service
    .from("admission_communication_jobs")
    .select(duplicateSelect)
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("template_id", input.templateId)
    .in("status", ["SENT", "DELIVERED"])
    .gte("created_at", duplicateSince)
    .limit(50);
  openQuery = input.applicationId
    ? openQuery.eq("application_id", input.applicationId)
    : openQuery.eq("lead_id", input.leadId ?? "");
  recentWorkflowQuery = input.applicationId
    ? recentWorkflowQuery.eq("application_id", input.applicationId)
    : recentWorkflowQuery.eq("lead_id", input.leadId ?? "");
  const [openResult, recentResult] = await Promise.all([openQuery, recentWorkflowQuery]);
  if (openResult.error || recentResult.error) {
    logger.error("student email duplicate check failed", {
      code: openResult.error?.code ?? recentResult.error?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const duplicateDecision = classifyStudentEmailDuplicate({
    jobs: [...(openResult.data ?? []), ...(recentResult.data ?? [])],
    actorUserId: ctx.session.user.id,
    nowMs: Date.now(),
  });
  if (duplicateDecision.action === "conflict") {
    throw new AppError("CONFLICT", duplicateDecision.message);
  }
  if (duplicateDecision.cancelPendingIds.length > 0) {
    const now = new Date().toISOString();
    const { data: replaced, error: replaceError } = await service
      .from("admission_communication_jobs")
      .update({
        status: "CANCELLED",
        claim_token: null,
        updated_at: now,
        last_error_category: "CANCELLED_BY_STAFF",
        last_error_message: "Replaced by a revised student-record schedule before send.",
      })
      .in("id", duplicateDecision.cancelPendingIds)
      .eq("institution_id", ctx.session.user.institution_id)
      .eq("status", "PENDING")
      .eq("trigger_source", "MANUAL")
      .eq("created_by_user_id", ctx.session.user.id)
      .like("idempotency_key", "student-record:%")
      .select("id");
    if (replaceError) {
      logger.error("student email schedule replacement failed", { code: replaceError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    if ((replaced ?? []).length !== duplicateDecision.cancelPendingIds.length) {
      throw new AppError(
        "CONFLICT",
        "A queued message changed while it was being replaced. A second message was not created.",
      );
    }
  }

  // Recipient is resolved server-side from the record. Never accept client email override.
  const recipientType = input.applicationId ? "APPLICANT" : "LEAD";
  const idempotencyKey = `student-record:${createHash("sha256")
    .update(`${ctx.session.user.institution_id}:${clientRequestId}`)
    .digest("hex")}`;
  const job = await createManualJob({
    templateId: input.templateId,
    channel: "EMAIL",
    recipientType,
    leadId: input.leadId ?? null,
    applicationId: input.applicationId ?? null,
    customEmail: null,
    scheduledFor: scheduleIso,
    idempotencyKey,
    manualStage: input.stage,
    authorized: ctx,
  });

  await writeAuditLog({
    institutionId: ctx.session.user.institution_id,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "STUDENT_RECORD_EMAIL_QUEUED",
    entityType: "ADMISSION_COMMUNICATION_JOB",
    entityId: job.id,
    after: {
      stage: input.stage,
      mode: scheduleIso ? "SCHEDULED" : "SEND_NOW",
      template_id: input.templateId,
      lead_id: input.leadId ?? null,
      application_id: input.applicationId ?? null,
      client_request_fingerprint: createHash("sha256").update(clientRequestId).digest("hex").slice(0, 16),
      replaced_pending_job_ids: duplicateDecision.cancelPendingIds,
      // Never log recipient address or custom content.
    },
  });

  return { job, mode: scheduleIso ? "SCHEDULED" : "SEND_NOW" };
}

export async function cancelQueuedStudentRecordEmail(jobId: string): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanCancelScheduledStudentEmail(ctx.studentCommunication);
  const service = createServiceRoleClient();
  const { data: existing } = await service
    .from("admission_communication_jobs")
    .select("id, lead_id, application_id, created_by_user_id, institution_id, trigger_source")
    .eq("id", jobId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!existing) throw new AppError("NOT_FOUND", "Job was not found.");
  if (!ctx.canManageLeadOps && existing.created_by_user_id !== ctx.session.user.id) {
    throw new AppError("FORBIDDEN", "You can only cancel emails you queued.");
  }
  await assertRecordAccess(ctx, {
    leadId: existing.lead_id,
    applicationId: existing.application_id,
  });
  return cancelStudentRecordEmailJob(jobId, ctx);
}

export async function listStudentRecordCommunicationHistory(input: {
  leadId?: string;
  applicationId?: string;
  limit?: number;
}): Promise<AdmissionCommunicationJob[]> {
  const ctx = await requireAdmissionsUser();
  if (!ctx.studentCommunication.canViewStudentCommunicationHistory) {
    throw new AppError("FORBIDDEN", "You do not have permission to view student communication history.");
  }
  await assertRecordAccess(ctx, input);
  const service = createServiceRoleClient();
  let query = service
    .from("admission_communication_jobs")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("created_at", { ascending: false })
    .limit(Math.min(input.limit ?? 20, 50));
  if (input.leadId) query = query.eq("lead_id", input.leadId);
  if (input.applicationId) query = query.eq("application_id", input.applicationId);
  const { data, error } = await query;
  if (error) {
    logger.error("listStudentRecordCommunicationHistory failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []) as AdmissionCommunicationJob[];
}
