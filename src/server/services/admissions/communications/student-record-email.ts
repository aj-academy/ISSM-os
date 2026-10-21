import "server-only";

import { createHash } from "node:crypto";
import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import {
  assertCanCancelScheduledStudentEmail,
  assertCanScheduleStudentRecordEmail,
  assertCanSendStudentRecordEmail,
  assertCanWriteCustomEmailContent,
  isRestrictedStudentEmailTemplateCode,
} from "@/lib/admissions/student-communication-permissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsUser, type AdmissionsAccessContext } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  cancelStudentRecordEmailJob,
  createManualJob,
  listCommunicationJobs,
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

function parseScheduleIso(input: string | null | undefined, requireFuture: boolean): string | null {
  if (!input || !String(input).trim()) return null;
  const date = new Date(String(input).trim());
  if (Number.isNaN(date.getTime())) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid scheduled date and time.", {
      fieldErrors: { scheduledFor: "Invalid date/time." },
    });
  }
  if (requireFuture && date.getTime() <= Date.now() + 30_000) {
    throw new AppError("VALIDATION_ERROR", "Scheduled time must be at least 30 seconds in the future.", {
      fieldErrors: { scheduledFor: "Choose a future time." },
    });
  }
  return date.toISOString();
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
      .select("id, assigned_to_user_id, institution_id, email, full_name, status")
      .eq("id", input.leadId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
    // Wave 1: only Lead Ops can send; when counsellor grants land, enforce assignment here.
    if (!ctx.canManageLeadOps && lead.assigned_to_user_id !== ctx.session.user.id) {
      throw new AppError("FORBIDDEN", "You can only email students assigned to you.");
    }
    return { kind: "LEAD" as const, lead };
  }
  if (input.applicationId) {
    const { data: application } = await service
      .from("admission_applications")
      .select("id, institution_id, application_number, status, applicant_id")
      .eq("id", input.applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!application) throw new AppError("NOT_FOUND", "Application was not found.");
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

  const allowRestricted =
    (input.stage === "OFFER" || input.stage === "ADMISSION") &&
    (ctx.canManageOffers || ctx.canManageConfirmations || ctx.canManageLeadOps);

  return (data ?? [])
    .map((row) => {
      const code = row.code ? String(row.code) : null;
      const restricted = isRestrictedStudentEmailTemplateCode(code);
      return {
        id: String(row.id),
        code,
        name: String(row.name ?? "Template"),
        subject: String(row.subject ?? ""),
        bodyPreview: String(row.body_text ?? "").slice(0, 280),
        restricted,
      };
    })
    .filter((row) => {
      if (!row.restricted) return true;
      return allowRestricted;
    });
}

export async function queueStudentRecordEmail(input: {
  leadId?: string | null;
  applicationId?: string | null;
  stage: StudentRecordEmailStage;
  templateId: string;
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

  const scheduleIso = parseScheduleIso(input.scheduledFor, true);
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
  if (
    isRestrictedStudentEmailTemplateCode(template.code) &&
    !(ctx.canManageOffers || ctx.canManageConfirmations || ctx.canManageLeadOps)
  ) {
    throw new AppError("FORBIDDEN", "This official template requires elevated Admissions permission.");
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
      // Never log recipient address or custom content.
    },
  });

  return { job, mode: scheduleIso ? "SCHEDULED" : "SEND_NOW" };
}

export async function cancelQueuedStudentRecordEmail(jobId: string): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanCancelScheduledStudentEmail(ctx.studentCommunication);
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
  return listCommunicationJobs({
    leadId: input.leadId,
    applicationId: input.applicationId,
    limit: input.limit,
  });
}
