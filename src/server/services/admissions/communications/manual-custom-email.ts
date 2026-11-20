import "server-only";

import { createHash } from "node:crypto";
import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import {
  assertCanSendStudentRecordEmail,
  assertCanWriteCustomEmailContent,
} from "@/lib/admissions/student-communication-permissions";
import {
  academicsComposerCapabilities,
  admissionsComposerCapabilities,
  placementsComposerCapabilities,
  type ManualComposerModule,
} from "@/lib/email/module-composer-authz";
import {
  parseRecipientList,
  redactEmailForDisplay,
  sanitizeManualEmailHtml,
  validateManualComposerInput,
} from "@/lib/email/manual-composer-policy";
import {
  defaultMessageClassForOrigin,
  type EmailMessageClass,
} from "@/lib/email/message-class";
import { isNonDeliverableOutboundEmail } from "@/lib/email/outbound-recipient-policy";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { isAcademicAdminSession } from "@/server/authz/academic-access";
import { requireModule, requirePlacementOperator } from "@/server/authz/modules";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  assertRowVisibleToActor,
  isScopeColumnMissing,
  isUserDataClassVisibleToActor,
  loadActorScopeContext,
  resolveActorWriteScopeId,
} from "@/server/identity/service-scope";
import { assertRecipientMayReceiveEmail } from "@/server/services/email/consent-store";
import { ensureDefaultAdmissionsTemplates } from "@/server/services/admissions/communications/default-templates";
import type { AdmissionCommunicationJob } from "@/types/admissions";
import { hasModuleAdminFor, isGlobalSuperAdminRole, type RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

type ComposerActor = {
  institutionId: string;
  userId: string;
  role: RoleCode;
  canManageLeadOps: boolean;
  moduleCode: ManualComposerModule;
};

async function authorizeComposerActor(moduleCode: ManualComposerModule): Promise<ComposerActor> {
  if (moduleCode === "ADMISSIONS") {
    const ctx = await requireAdmissionsUser();
    const caps = admissionsComposerCapabilities({
      canSendStudentRecordEmail: ctx.studentCommunication.canSendStudentRecordEmail,
      canWriteCustomEmailContent: ctx.studentCommunication.canWriteCustomEmailContent,
      canViewStudentCommunicationHistory:
        ctx.studentCommunication.canViewStudentCommunicationHistory,
    });
    if (!caps.canSend) {
      assertCanSendStudentRecordEmail(ctx.studentCommunication);
      assertCanWriteCustomEmailContent(ctx.studentCommunication);
    }
    return {
      institutionId: ctx.session.user.institution_id,
      userId: ctx.session.user.id,
      role: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      canManageLeadOps: ctx.canManageLeadOps,
      moduleCode,
    };
  }

  if (moduleCode === "ACADEMICS") {
    const session = await requireModule("ACADEMICS");
    const isStaff =
      isAcademicAdminSession(session) ||
      isGlobalSuperAdminRole(session.roles) ||
      hasModuleAdminFor(session.moduleRoles, "ACADEMICS") ||
      session.roles.includes("FACULTY") ||
      session.moduleRoles.some((row) => row.module.toUpperCase() === "ACADEMICS");
    const caps = academicsComposerCapabilities({
      isAcademicStaff: isStaff,
      isModuleAdmin: isAcademicAdminSession(session),
    });
    if (!caps.canSend) {
      throw new AppError("FORBIDDEN", "You do not have permission to send Academics emails.");
    }
    return {
      institutionId: session.user.institution_id,
      userId: session.user.id,
      role: (session.roles[0] ?? "FACULTY") as RoleCode,
      canManageLeadOps: false,
      moduleCode,
    };
  }

  const session = await requirePlacementOperator();
  const caps = placementsComposerCapabilities({ isPlacementOperator: true });
  if (!caps.canSend) {
    throw new AppError("FORBIDDEN", "You do not have permission to send Placements emails.");
  }
  return {
    institutionId: session.user.institution_id,
    userId: session.user.id,
    role: (session.roles[0] ?? "PLACEMENT_COORDINATOR") as RoleCode,
    canManageLeadOps: false,
    moduleCode: "PLACEMENTS",
  };
}

async function assertLeadOrApplicationAccess(input: {
  institutionId: string;
  userId: string;
  canManageLeadOps: boolean;
  leadId?: string | null;
  applicationId?: string | null;
}) {
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(input.userId, service);
  if (input.leadId) {
    await assertRowVisibleToActor(scopeCtx, "admission_leads", input.leadId, { service });
    const { data: lead } = await service
      .from("admission_leads")
      .select("id, assigned_to_user_id, email, deleted_at")
      .eq("id", input.leadId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (!lead || lead.deleted_at) throw new AppError("NOT_FOUND", "Lead was not found.");
    if (!input.canManageLeadOps && lead.assigned_to_user_id !== input.userId) {
      throw new AppError("FORBIDDEN", "You can only email students assigned to you.");
    }
    return {
      leadId: lead.id as string,
      applicationId: null as string | null,
      studentUserId: null as string | null,
      employerId: null as string | null,
    };
  }
  if (input.applicationId) {
    await assertRowVisibleToActor(scopeCtx, "admission_applications", input.applicationId, { service });
    const { data: application } = await service
      .from("admission_applications")
      .select("id, applicant_id")
      .eq("id", input.applicationId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (!application) throw new AppError("NOT_FOUND", "Application was not found.");
    if (!input.canManageLeadOps) {
      const { data: linked } = await service
        .from("admission_leads")
        .select("id, assigned_to_user_id")
        .eq("institution_id", input.institutionId)
        .eq("converted_application_id", input.applicationId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!linked || linked.assigned_to_user_id !== input.userId) {
        throw new AppError("FORBIDDEN", "You can only email students assigned to you.");
      }
    }
    return {
      leadId: null as string | null,
      applicationId: application.id as string,
      studentUserId: null as string | null,
      employerId: null as string | null,
    };
  }
  throw new AppError("VALIDATION_ERROR", "A lead or application is required.");
}

async function assertStudentOrEmployerAccess(input: {
  institutionId: string;
  actorUserId: string;
  studentUserId?: string | null;
  employerId?: string | null;
}) {
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(input.actorUserId, service);
  if (input.studentUserId) {
    const { data: user } = await service
      .from("users")
      .select("id, institution_id, email")
      .eq("id", input.studentUserId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (!user) throw new AppError("NOT_FOUND", "Student record was not found in this institution.");
    if (!(await isUserDataClassVisibleToActor(scopeCtx, user.id, service, input.actorUserId))) {
      throw new AppError("NOT_FOUND", "Student record was not found in this institution.");
    }
    return {
      leadId: null as string | null,
      applicationId: null as string | null,
      studentUserId: user.id as string,
      employerId: null as string | null,
    };
  }
  if (input.employerId) {
    await assertRowVisibleToActor(scopeCtx, "placement_companies", input.employerId, { service });
    const { data: company } = await service
      .from("placement_companies")
      .select("id, institution_id")
      .eq("id", input.employerId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (!company) throw new AppError("NOT_FOUND", "Employer record was not found in this institution.");
    return {
      leadId: null as string | null,
      applicationId: null as string | null,
      studentUserId: null as string | null,
      employerId: company.id as string,
    };
  }
  throw new AppError(
    "VALIDATION_ERROR",
    "A linked student or employer record is required for this module.",
  );
}

function stableRequestId(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(value)) {
    throw new AppError("VALIDATION_ERROR", "A valid client request id is required.", {
      fieldErrors: { clientRequestId: "Refresh and try again." },
    });
  }
  return value;
}

export type QueueManualCustomEmailInput = {
  moduleCode?: ManualComposerModule;
  leadId?: string | null;
  applicationId?: string | null;
  studentUserId?: string | null;
  employerId?: string | null;
  to: string | string[];
  cc?: string | string[] | null;
  bcc?: string | string[] | null;
  subject: string;
  bodyText: string;
  bodyHtml?: string | null;
  draftId?: string | null;
  clientRequestId: string;
  messageClass?: EmailMessageClass;
  /** Explicit marketing consent when promotional and ledger empty. Default null = deny. */
  marketingConsentGranted?: boolean | null;
};

/**
 * Explicit staff Send for freeform module email.
 * Queues onto admission_communication_jobs using MANUAL_CUSTOM_EMAIL template shell.
 * From-address remains institution/provider configured identity (no spoofing).
 */
export async function queueManualCustomEmail(
  input: QueueManualCustomEmailInput,
): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const moduleCode = input.moduleCode ?? "ADMISSIONS";
  const actor = await authorizeComposerActor(moduleCode);

  const validated = validateManualComposerInput({
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    subject: input.subject,
    bodyText: input.bodyText,
    bodyHtml: input.bodyHtml,
  });
  if (!validated.ok) {
    throw new AppError("VALIDATION_ERROR", "Email composer validation failed.", {
      fieldErrors: validated.fieldErrors,
    });
  }

  for (const address of [...validated.to, ...validated.cc, ...validated.bcc]) {
    if (isNonDeliverableOutboundEmail(address)) {
      throw new AppError("VALIDATION_ERROR", "One or more recipients use a non-deliverable domain.", {
        fieldErrors: { to: "Remove synthetic or non-deliverable addresses." },
      });
    }
  }

  const messageClass = input.messageClass ?? defaultMessageClassForOrigin("MANUAL");
  const record =
    moduleCode === "ADMISSIONS"
      ? await assertLeadOrApplicationAccess({
          institutionId: actor.institutionId,
          userId: actor.userId,
          canManageLeadOps: actor.canManageLeadOps,
          leadId: input.leadId,
          applicationId: input.applicationId,
        })
      : await assertStudentOrEmployerAccess({
          institutionId: actor.institutionId,
          actorUserId: actor.userId,
          studentUserId: input.studentUserId,
          employerId: input.employerId,
        });

  const consent = await assertRecipientMayReceiveEmail({
    institutionId: actor.institutionId,
    messageClass,
    email: validated.to[0] ?? null,
    leadId: record.leadId,
    applicationId: record.applicationId,
    studentUserId: record.studentUserId,
    employerId: record.employerId,
  });
  let consentSnapshot = consent.ok ? consent.snapshot : "UNKNOWN";
  if (!consent.ok) {
    if (messageClass === "TRANSACTIONAL") {
      throw new AppError("FORBIDDEN", consent.reason);
    }
    // Promotional: allow only with explicit staff-attested marketingConsentGranted
    // when the consent ledger is empty / not yet migrated.
    if (input.marketingConsentGranted !== true) {
      throw new AppError("FORBIDDEN", consent.reason);
    }
    consentSnapshot = "LEGACY_BOOLEAN_FALLBACK";
  }

  await ensureDefaultAdmissionsTemplates(actor.institutionId);
  const service = createServiceRoleClient();
  const { data: template } = await service
    .from("admission_communication_templates")
    .select("id")
    .eq("institution_id", actor.institutionId)
    .eq("code", "MANUAL_CUSTOM_EMAIL")
    .eq("channel", "EMAIL")
    .eq("active", true)
    .maybeSingle();
  if (!template?.id) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Manual custom email template is not installed. Install default templates first.",
    );
  }

  const requestId = stableRequestId(input.clientRequestId);
  const idempotencyKey = `manual-custom:${createHash("sha256")
    .update(
      [
        actor.institutionId,
        actor.userId,
        moduleCode,
        record.leadId ?? "",
        record.applicationId ?? "",
        record.studentUserId ?? "",
        record.employerId ?? "",
        requestId,
        validated.to.join(","),
        validated.subject,
      ].join("|"),
    )
    .digest("hex")
    .slice(0, 48)}`;

  const primaryTo = validated.to[0]!;
  const bodyHtml = validated.bodyHtml ? sanitizeManualEmailHtml(validated.bodyHtml) : null;

  const { data, error } = await service
    .from("admission_communication_jobs")
    .insert({
      institution_id: actor.institutionId,
      domain_event_id: null,
      rule_id: null,
      template_id: template.id,
      channel: "EMAIL",
      status: "PENDING",
      recipient_type: "CUSTOM_EMAIL",
      recipient_key: `custom:${primaryTo}`,
      recipient_address_redacted: redactEmailForDisplay(primaryTo),
      lead_id: record.leadId,
      application_id: record.applicationId,
      student_user_id: record.studentUserId,
      employer_id: record.employerId,
      idempotency_key: idempotencyKey,
      scheduled_for: new Date().toISOString(),
      trigger_source: "MANUAL",
      created_by_user_id: actor.userId,
      manual_stage:
        moduleCode === "ADMISSIONS"
          ? record.applicationId
            ? "APPLICATION"
            : "LEAD"
          : moduleCode,
      custom_subject: validated.subject,
      custom_body_text: validated.bodyText,
      custom_body_html: bodyHtml,
      origin: "MANUAL",
      message_class: messageClass,
      module_code: moduleCode,
      consent_status_snapshot: consentSnapshot,
      cc_addresses_redacted: validated.cc.map(redactEmailForDisplay),
      bcc_addresses_redacted: validated.bcc.map(redactEmailForDisplay),
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      const { data: existing } = await service
        .from("admission_communication_jobs")
        .select("*")
        .eq("institution_id", actor.institutionId)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (existing) return existing as AdmissionCommunicationJob;
    }
    if (error.message?.includes("custom_subject") || error.code === "PGRST204") {
      throw new AppError(
        "VALIDATION_ERROR",
        "Manual composer database columns are not applied yet. Review migration 20261111220000 before QA activation.",
      );
    }
    logger.error("queueManualCustomEmail insert failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const job = data as AdmissionCommunicationJob;
  const recipientRows = [
    ...validated.to.map((address) => ({
      institution_id: actor.institutionId,
      job_id: job.id,
      kind: "TO",
      address_normalized: address,
      address_redacted: redactEmailForDisplay(address),
    })),
    ...validated.cc.map((address) => ({
      institution_id: actor.institutionId,
      job_id: job.id,
      kind: "CC",
      address_normalized: address,
      address_redacted: redactEmailForDisplay(address),
    })),
    ...validated.bcc.map((address) => ({
      institution_id: actor.institutionId,
      job_id: job.id,
      kind: "BCC",
      address_normalized: address,
      address_redacted: redactEmailForDisplay(address),
    })),
  ];
  const { error: recipientError } = await service
    .from("admission_communication_job_recipients")
    .insert(recipientRows);
  if (recipientError) {
    logger.error("queueManualCustomEmail recipients failed", { code: recipientError.code });
  }

  if (input.draftId) {
    await service
      .from("institution_email_drafts")
      .update({ status: "QUEUED", updated_by_user_id: actor.userId })
      .eq("id", input.draftId)
      .eq("institution_id", actor.institutionId)
      .eq("created_by_user_id", actor.userId)
      .eq("status", "OPEN");
  }

  await writeAuditLog({
    institutionId: actor.institutionId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "MANUAL_CUSTOM_EMAIL_QUEUED",
    entityType: "ADMISSION_COMMUNICATION_JOB",
    entityId: job.id,
    after: {
      origin: "MANUAL",
      module_code: moduleCode,
      message_class: messageClass,
      to_count: validated.to.length,
      cc_count: validated.cc.length,
      bcc_count: validated.bcc.length,
    },
  });

  return job;
}

export type SaveEmailDraftInput = {
  draftId?: string | null;
  moduleCode?: ManualComposerModule;
  leadId?: string | null;
  applicationId?: string | null;
  studentUserId?: string | null;
  employerId?: string | null;
  to: string | string[];
  cc?: string | string[] | null;
  bcc?: string | string[] | null;
  subject: string;
  bodyText: string;
  bodyHtml?: string | null;
};

export async function saveInstitutionEmailDraft(input: SaveEmailDraftInput) {
  requireConfigured();
  const moduleCode = input.moduleCode ?? "ADMISSIONS";
  const actor = await authorizeComposerActor(moduleCode);

  const to = parseRecipientList(input.to);
  const cc = parseRecipientList(input.cc);
  const bcc = parseRecipientList(input.bcc);
  const subject = input.subject.trim().slice(0, 200);
  const bodyText = input.bodyText.slice(0, 50_000);
  const bodyHtml = input.bodyHtml
    ? sanitizeManualEmailHtml(input.bodyHtml).slice(0, 50_000)
    : null;

  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(actor.userId, service);
  if (input.leadId) {
    await assertRowVisibleToActor(scopeCtx, "admission_leads", input.leadId, { service });
  }
  if (input.applicationId) {
    await assertRowVisibleToActor(scopeCtx, "admission_applications", input.applicationId, { service });
  }
  if (input.employerId) {
    await assertRowVisibleToActor(scopeCtx, "placement_companies", input.employerId, { service });
  }
  if (input.studentUserId && !(await isUserDataClassVisibleToActor(scopeCtx, input.studentUserId, service, actor.userId))) {
    throw new AppError("NOT_FOUND", "Student record was not found in this institution.");
  }
  const writeScopeId = await resolveActorWriteScopeId(actor.userId, actor.institutionId, service);
  const row = {
    institution_id: actor.institutionId,
    module_code: moduleCode,
    created_by_user_id: actor.userId,
    updated_by_user_id: actor.userId,
    lead_id: input.leadId ?? null,
    application_id: input.applicationId ?? null,
    student_user_id: input.studentUserId ?? null,
    employer_id: input.employerId ?? null,
    to_addresses: to,
    cc_addresses: cc,
    bcc_addresses: bcc,
    subject,
    body_text: bodyText,
    body_html: bodyHtml,
    status: "OPEN",
  };

  if (input.draftId) {
    await assertRowVisibleToActor(scopeCtx, "institution_email_drafts", input.draftId, { service });
    const { data, error } = await service
      .from("institution_email_drafts")
      .update(row)
      .eq("id", input.draftId)
      .eq("institution_id", actor.institutionId)
      .eq("created_by_user_id", actor.userId)
      .eq("status", "OPEN")
      .select("id, updated_at")
      .maybeSingle();
    if (error || !data) {
      throw new AppError("NOT_FOUND", "Draft was not found or is no longer editable.");
    }
    return data;
  }

  let { data, error } = await service
    .from("institution_email_drafts")
    .insert((writeScopeId ? { ...row, scope_id: writeScopeId } : row) as typeof row)
    .select("id, updated_at")
    .single();
  if (error && writeScopeId && isScopeColumnMissing(error)) {
    ({ data, error } = await service
      .from("institution_email_drafts")
      .insert(row)
      .select("id, updated_at")
      .single());
  }
  if (error || !data) {
    if (error?.message?.includes("institution_email_drafts") || error?.code === "PGRST204") {
      throw new AppError(
        "VALIDATION_ERROR",
        "Email draft table is not applied yet. Review migration 20261111220000 before QA activation.",
      );
    }
    logger.error("saveInstitutionEmailDraft failed", { code: error?.code ?? "NO_ROW" });
    throw new AppError("INTERNAL_ERROR");
  }
  return data;
}

export async function discardInstitutionEmailDraft(
  draftId: string,
  moduleCode: ManualComposerModule = "ADMISSIONS",
) {
  requireConfigured();
  const actor = await authorizeComposerActor(moduleCode);
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(actor.userId, service);
  await assertRowVisibleToActor(scopeCtx, "institution_email_drafts", draftId, { service });
  const { data, error } = await service
    .from("institution_email_drafts")
    .update({
      status: "DISCARDED",
      discarded_at: new Date().toISOString(),
      updated_by_user_id: actor.userId,
    })
    .eq("id", draftId)
    .eq("institution_id", actor.institutionId)
    .eq("created_by_user_id", actor.userId)
    .eq("status", "OPEN")
    .select("id")
    .maybeSingle();
  if (error || !data) {
    throw new AppError("NOT_FOUND", "Draft was not found.");
  }
  return data;
}
