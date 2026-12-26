import "server-only";

import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_COMMUNICATION_MAX_ATTEMPTS,
  ADMISSION_COMMUNICATION_RECIPIENT_TYPES,
  ADMISSION_COMMUNICATION_STALE_SECONDS,
  ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST,
  communicationJobIdempotencyKey,
  isValidCommunicationEmail,
  type AdmissionCommunicationChannel,
  type AdmissionCommunicationRecipientType,
} from "@/lib/admissions/communications/policy";
import { defaultTemplateByCode } from "@/lib/admissions/communications/default-templates";
import { isDiagnosticCommunicationJob } from "@/lib/admissions/communications/email-diagnostics-policy";
import {
  isWhatsAppDiagnosticCommunicationJob,
  isWhatsAppDiagnosticOperationKey,
  manualWhatsAppJobIdempotencyKey,
} from "@/lib/admissions/communications/whatsapp-diagnostics-policy";
import {
  evaluateWhatsAppSendGate,
  isValidWhatsAppE164,
  parseWhatsAppChannelSecurityConfig,
} from "@/lib/admissions/communications/whatsapp-security";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager, type AdmissionsAccessContext } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  assertRowVisibleToActor,
  loadActorScopeContext,
} from "@/server/identity/service-scope";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import {
  loadInstitutionApplicant,
  loadInstitutionUser,
  verifyInstitutionReferences,
} from "@/server/services/admissions/communications/scope";
import { loadWhatsAppConsentBundle } from "@/server/services/admissions/communications/whatsapp-consent";
import type {
  AdmissionCommunicationJob,
  AdmissionCommunicationJobStatus,
  AdmissionCommunicationTriggerSource,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

type RpcClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
};

export type AdmissionCommunicationJobClaimed = AdmissionCommunicationJob & {
  claim_token: string;
};

export function createAdmissionCommunicationJobQueue(client: RpcClient = createServiceRoleClient()) {
  return {
    async claim(options: { limit?: number } = {}) {
      const { data, error } = await client.rpc("admissions_claim_communication_jobs", {
        p_limit: options.limit ?? 25,
        p_max_attempts: ADMISSION_COMMUNICATION_MAX_ATTEMPTS,
        p_stale_seconds: ADMISSION_COMMUNICATION_STALE_SECONDS,
      });
      if (error) throw new Error(`COMMUNICATION_JOB_CLAIM_FAILED:${error.code ?? "UNKNOWN"}`);
      return (Array.isArray(data) ? data : []) as AdmissionCommunicationJobClaimed[];
    },

    async complete(
      job: Pick<AdmissionCommunicationJob, "id" | "claim_token">,
      options: { providerMessageId?: string | null; skipped?: boolean } = {},
    ) {
      if (!job.claim_token) return false;
      const { data, error } = await client.rpc("admissions_complete_communication_job", {
        p_job_id: job.id,
        p_claim_token: job.claim_token,
        p_provider_message_id: options.providerMessageId ?? null,
        p_skipped: options.skipped === true,
      });
      if (error) throw new Error(`COMMUNICATION_JOB_COMPLETE_FAILED:${error.code ?? "UNKNOWN"}`);
      return data === true;
    },

    async fail(
      job: Pick<AdmissionCommunicationJob, "id" | "claim_token" | "max_attempts">,
      failure: { retryable: boolean; category: string; message: string },
    ) {
      if (!job.claim_token) return false;
      const perJob =
        typeof job.max_attempts === "number" && Number.isFinite(job.max_attempts) && job.max_attempts >= 1
          ? Math.floor(job.max_attempts)
          : ADMISSION_COMMUNICATION_MAX_ATTEMPTS;
      const { data, error } = await client.rpc("admissions_fail_communication_job", {
        p_job_id: job.id,
        p_claim_token: job.claim_token,
        p_retryable: failure.retryable,
        p_error_category: failure.category,
        p_error_message: failure.message,
        p_max_attempts: perJob,
      });
      if (error) throw new Error(`COMMUNICATION_JOB_FAIL_FAILED:${error.code ?? "UNKNOWN"}`);
      return data === true;
    },
  };
}

export async function listCommunicationJobs(filters: {
  leadId?: string;
  applicationId?: string;
  status?: AdmissionCommunicationJobStatus | "ALL";
  channel?: AdmissionCommunicationChannel | "ALL";
  limit?: number;
}): Promise<AdmissionCommunicationJob[]> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("admission_communication_jobs")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("created_at", { ascending: false })
    .limit(Math.min(filters.limit ?? 50, 200));
  if (filters.leadId) query = query.eq("lead_id", filters.leadId);
  if (filters.applicationId) query = query.eq("application_id", filters.applicationId);
  if (filters.status && filters.status !== "ALL") query = query.eq("status", filters.status);
  if (filters.channel && filters.channel !== "ALL") query = query.eq("channel", filters.channel);
  const { data, error } = await query;
  if (error) {
    logger.error("listCommunicationJobs failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []) as AdmissionCommunicationJob[];
}

export function redactRecipientAddress(address: string, channel: AdmissionCommunicationChannel) {
  const value = address.trim();
  if (!value) return null;
  if (channel === "EMAIL") {
    const at = value.indexOf("@");
    if (at <= 0) return "***";
    return `${value.slice(0, 1)}***${value.slice(at)}`;
  }
  const digits = value.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  return `***${digits.slice(-4)}`;
}

type ManualRecipient = {
  recipientKey: string;
  address: string;
  leadId: string | null;
  applicationId: string | null;
};

/**
 * Manual sends never trust a client-supplied recipient key or address: the
 * recipient is derived from lead / application ids proven to belong to the
 * caller's institution.
 */
async function resolveManualRecipient(input: {
  institutionId: string;
  actorUserId?: string | null;
  channel: AdmissionCommunicationChannel;
  recipientType: AdmissionCommunicationRecipientType;
  leadId?: string | null;
  applicationId?: string | null;
  customEmail?: string | null;
}): Promise<ManualRecipient> {
  const service = createServiceRoleClient();
  const scoped = await verifyInstitutionReferences(service, input.institutionId, {
    leadId: input.leadId,
    applicationId: input.applicationId,
  });
  if (!scoped) throw new AppError("NOT_FOUND", "Lead or application was not found.");
  const { leadId, applicationId } = scoped;
  if (input.actorUserId) {
    const scopeCtx = await loadActorScopeContext(input.actorUserId, service);
    await assertRowVisibleToActor(scopeCtx, "admission_leads", leadId, { service });
    await assertRowVisibleToActor(scopeCtx, "admission_applications", applicationId, { service });
  }
  const unavailable = () => new AppError("VALIDATION_ERROR", "Recipient contact is unavailable.");

  if (input.recipientType === "CUSTOM_EMAIL") {
    const email = (input.customEmail ?? "").trim();
    if (input.channel !== "EMAIL") {
      throw new AppError("VALIDATION_ERROR", "Custom recipients are email only.");
    }
    if (!isValidCommunicationEmail(email)) {
      throw new AppError("VALIDATION_ERROR", "Enter a valid recipient email.", {
        fieldErrors: { customEmail: "Enter a valid email address." },
      });
    }
    return { recipientKey: `custom:${email.toLowerCase()}`, address: email, leadId, applicationId };
  }

  if (input.recipientType === "LEAD" || input.recipientType === "ASSIGNED_COUNSELLOR") {
    if (!leadId) throw new AppError("VALIDATION_ERROR", "A lead is required for this recipient.");
    const { data: lead } = await service
      .from("admission_leads")
      .select("id, mobile, email, assigned_to_user_id")
      .eq("id", leadId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
    if (input.recipientType === "ASSIGNED_COUNSELLOR") {
      if (input.channel !== "EMAIL") {
        throw new AppError("VALIDATION_ERROR", "Counsellor notifications are email only.");
      }
      if (!lead.assigned_to_user_id) throw unavailable();
      const user = await loadInstitutionUser(service, input.institutionId, lead.assigned_to_user_id);
      if (!user?.email) throw unavailable();
      return { recipientKey: `counsellor:${user.id}`, address: user.email, leadId, applicationId };
    }
    const address = input.channel === "WHATSAPP" ? lead.mobile : lead.email;
    if (!address) throw unavailable();
    const suffix = input.channel === "WHATSAPP" ? "mobile" : "email";
    return { recipientKey: `lead:${lead.id}:${suffix}`, address, leadId, applicationId };
  }

  if (!applicationId) {
    throw new AppError("VALIDATION_ERROR", "An application is required for this recipient.");
  }
  const { data: app } = await service
    .from("admission_applications")
    .select("applicant_id")
    .eq("id", applicationId)
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  const applicant = app?.applicant_id
    ? await loadInstitutionApplicant(service, input.institutionId, app.applicant_id)
    : null;
  if (!applicant) throw new AppError("NOT_FOUND", "Applicant was not found.");
  const address = input.channel === "WHATSAPP" ? applicant.mobile : applicant.email;
  if (!address) throw unavailable();
  const suffix = input.channel === "WHATSAPP" ? "mobile" : "email";
  return { recipientKey: `applicant:${applicant.id}:${suffix}`, address, leadId, applicationId };
}

function sanitizeVariableOverrides(
  overrides: Record<string, string> | null | undefined,
): Record<string, string> {
  if (!overrides || typeof overrides !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(overrides)) {
    if (!ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST.includes(key as (typeof ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST)[number])) {
      continue;
    }
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 2000) continue;
    out[key] = trimmed;
  }
  return out;
}

export async function assertWhatsAppOutboundRateLimit(input: {
  institutionId: string;
  rateLimitPerHour: number;
}) {
  const service = createServiceRoleClient();
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await service
    .from("admission_communication_jobs")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", input.institutionId)
    .eq("channel", "WHATSAPP")
    .gte("created_at", since);
  if (error) {
    logger.error("WhatsApp rate-limit count failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if ((count ?? 0) >= input.rateLimitPerHour) {
    throw new AppError(
      "RATE_LIMITED",
      `WhatsApp outbound rate limit reached (${input.rateLimitPerHour} per hour).`,
    );
  }
}

/** Staff freeform compose payload — stored in variable_overrides (no migration). */
export type ManualStaffComposePayload = {
  subject: string;
  bodyText: string;
  cc?: string[];
  bcc?: string[];
};

function sanitizeStaffComposeOverrides(
  payload: ManualStaffComposePayload | null | undefined,
): Record<string, string> {
  if (!payload) return {};
  const subject = payload.subject.trim().slice(0, 200);
  const bodyText = payload.bodyText.trim().slice(0, 50_000);
  if (!subject || !bodyText) return {};
  const cc = (payload.cc ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean).slice(0, 25);
  const bcc = (payload.bcc ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean).slice(0, 25);
  return {
    staff_compose: "1",
    staff_subject: subject,
    staff_body: bodyText,
    ...(cc.length ? { staff_cc: cc.join(",") } : {}),
    ...(bcc.length ? { staff_bcc: bcc.join(",") } : {}),
  };
}

export async function createManualJob(input: {
  templateId: string;
  channel: AdmissionCommunicationChannel;
  recipientType: AdmissionCommunicationRecipientType;
  leadId?: string | null;
  applicationId?: string | null;
  customEmail?: string | null;
  scheduledFor?: string | null;
  /** Stable key for double-submit protection. Omit for one-off workflow sends. */
  idempotencyKey?: string | null;
  /**
   * Required for staff WhatsApp manual sends — UUID used for duplicate protection.
   * Prefer this over a timestamped idempotency key.
   */
  operationKey?: string | null;
  /** Set only for student-record emails. Other manual jobs leave this null. */
  manualStage?: string | null;
  /** Allowlisted one-time vars (e.g. assessment_url, meeting_link). */
  variableOverrides?: Record<string, string> | null;
  /** Optional WhatsApp inbox conversation to attach outbound thread rows. */
  whatsappConversationId?: string | null;
  /** Freeform staff compose (requires write_custom upstream). */
  staffCompose?: ManualStaffComposePayload | null;
  /**
   * Already-authorized Admissions actor. Student-record email passes the
   * session from requireAdmissionsUser after capability checks. Other callers
   * omit this and remain Lead Ops only.
   */
  authorized?: AdmissionsAccessContext;
}): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const ctx = input.authorized ?? (await requireAdmissionsLeadOpsManager());
  if (input.authorized && input.authorized.session.user.institution_id !== ctx.session.user.institution_id) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  // WhatsApp Cloud API sends (manual composer / inbox) are Lead Ops only.
  // Counsellors use external personal WhatsApp via wa.me — not this path.
  if (input.authorized && input.channel === "WHATSAPP" && !input.authorized.canManageLeadOps) {
    throw new AppError("FORBIDDEN", "WhatsApp sends require Lead Desk access.");
  }
  const institutionId = ctx.session.user.institution_id;
  if (!ADMISSION_COMMUNICATION_RECIPIENT_TYPES.includes(input.recipientType)) {
    throw new AppError("VALIDATION_ERROR", "Invalid recipient type.");
  }
  const service = createServiceRoleClient();

  const { data: template } = await service
    .from("admission_communication_templates")
    .select("id, channel, active")
    .eq("id", input.templateId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!template || !template.active) {
    throw new AppError("NOT_FOUND", "Active template was not found.");
  }
  if (template.channel !== input.channel) {
    throw new AppError("VALIDATION_ERROR", "Template channel does not match.");
  }

  const recipient = await resolveManualRecipient({
    ...input,
    institutionId,
    actorUserId: ctx.session.user.id,
  });

  if (input.channel === "WHATSAPP") {
    if (!isValidWhatsAppE164(recipient.address)) {
      throw new AppError("VALIDATION_ERROR", "Lead mobile must be a valid E.164 number.", {
        fieldErrors: { leadId: "Recipient mobile is not a valid international number." },
      });
    }
    const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
      institutionId,
      "WHATSAPP",
    );
    const security = parseWhatsAppChannelSecurityConfig(config);
    const accessToken =
      secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
    const phoneNumberId =
      security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";
    const { evaluateWhatsAppQaDiagnosticOnlyOutbound } = await import(
      "@/server/services/admissions/communications/whatsapp-qa-diagnostic-only"
    );
    const { data: waTemplateMeta } = await service
      .from("admission_communication_templates")
      .select("code, meta_category, meta_status")
      .eq("id", input.templateId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    const qaGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
      isSessionMessage: false,
      triggerSource: "MANUAL",
      templateCode: (waTemplateMeta?.code as string | null) ?? null,
      phoneNumberId,
      recipientMobile: recipient.address,
    });
    if (!qaGate.allowed) {
      throw new AppError("FORBIDDEN", qaGate.message);
    }
    const consentBundle = await loadWhatsAppConsentBundle({
      institutionId,
      leadId: recipient.leadId,
    });
    const gate = evaluateWhatsAppSendGate({
      channelEnabled: enabled,
      liveEnabled: security.liveEnabled,
      consentStatus: consentBundle.status,
      hasAccessToken: Boolean(accessToken),
      hasPhoneNumberId: Boolean(phoneNumberId),
      metaCategory:
        typeof waTemplateMeta?.meta_category === "string" ? waTemplateMeta.meta_category : null,
      marketingConsentStatus: consentBundle.marketingStatus,
      metaStatus: typeof waTemplateMeta?.meta_status === "string" ? waTemplateMeta.meta_status : null,
      requireMetaApproved: true,
    });
    if (!gate.allowed) {
      throw new AppError("VALIDATION_ERROR", gate.message);
    }
    await assertWhatsAppOutboundRateLimit({
      institutionId,
      rateLimitPerHour: security.rateLimitPerHour,
    });
  }

  let idempotencyKey = input.idempotencyKey?.trim() || "";
  if (!idempotencyKey && input.channel === "WHATSAPP") {
    const operationKey = String(input.operationKey ?? "").trim();
    if (!isWhatsAppDiagnosticOperationKey(operationKey)) {
      throw new AppError("VALIDATION_ERROR", "A valid operation key is required for WhatsApp sends.", {
        fieldErrors: { operationKey: "Provide a UUID operation key." },
      });
    }
    idempotencyKey = manualWhatsAppJobIdempotencyKey(operationKey);
  }
  if (!idempotencyKey) {
    idempotencyKey = `manual:${input.templateId}:${recipient.recipientKey}:${Date.now()}`;
  }
  const variableOverrides: Record<string, string> = {
    ...sanitizeVariableOverrides(input.variableOverrides),
    ...sanitizeStaffComposeOverrides(input.staffCompose),
  };
  const conversationId = String(input.whatsappConversationId ?? "").trim();
  if (conversationId && input.channel === "WHATSAPP") {
    variableOverrides.__wa_conversation_id__ = conversationId;
  }
  const baseManualRow = {
    institution_id: institutionId,
    domain_event_id: null,
    rule_id: null,
    template_id: input.templateId,
    channel: input.channel,
    status: "PENDING",
    recipient_type: input.recipientType,
    recipient_key: recipient.recipientKey,
    recipient_address_redacted: redactRecipientAddress(recipient.address, input.channel),
    lead_id: recipient.leadId,
    application_id: recipient.applicationId,
    idempotency_key: idempotencyKey,
    scheduled_for: input.scheduledFor ?? new Date().toISOString(),
    trigger_source: "MANUAL" satisfies AdmissionCommunicationTriggerSource,
    variable_overrides: variableOverrides,
  };
  let { data, error } = await service
    .from("admission_communication_jobs")
    .insert({
      ...baseManualRow,
      created_by_user_id: ctx.session.user.id,
      manual_stage: input.manualStage ?? null,
    })
    .select("*")
    .single();
  if (
    error &&
    input.manualStage == null &&
    (error.code === "PGRST204" ||
      error.code === "42703" ||
      /created_by_user_id|manual_stage/i.test(error.message ?? ""))
  ) {
    ({ data, error } = await service
      .from("admission_communication_jobs")
      .insert(baseManualRow)
      .select("*")
      .single());
  }
  if (error) {
    const stableKey =
      Boolean(input.idempotencyKey?.trim()) ||
      (input.channel === "WHATSAPP" && Boolean(input.operationKey?.trim()));
    if (error.code === "23505" && stableKey) {
      const { data: existing } = await service
        .from("admission_communication_jobs")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (existing) return existing as AdmissionCommunicationJob;
    }
    logger.error("createManualJob failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "COMMUNICATION_JOB_QUEUED",
    entityType: "ADMISSION_COMMUNICATION_JOB",
    entityId: (data as AdmissionCommunicationJob).id,
    after: { channel: input.channel, recipient_type: input.recipientType, trigger_source: "MANUAL" },
  });
  return data as AdmissionCommunicationJob;
}

/**
 * Cancel a PENDING/queued MANUAL student-record email before the worker claims it.
 * Does not delete Auth identities or alter templates. Fail-closed if already processing/sent.
 */
export async function cancelStudentRecordEmailJob(
  jobId: string,
  ctx?: Awaited<ReturnType<typeof requireAdmissionsLeadOpsManager>>,
): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const auth = ctx ?? (await requireAdmissionsLeadOpsManager());
  const institutionId = auth.session.user.institution_id;
  const service = createServiceRoleClient();
  const { data: existing } = await service
    .from("admission_communication_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!existing) throw new AppError("NOT_FOUND", "Job was not found.");
  if (existing.trigger_source !== "MANUAL") {
    throw new AppError("FORBIDDEN", "Only manually queued student emails can be cancelled here.");
  }
  if (existing.status !== "PENDING") {
    throw new AppError("CONFLICT", "Only pending scheduled or queued emails can be cancelled.");
  }
  const now = new Date().toISOString();
  const { data, error } = await service
    .from("admission_communication_jobs")
    .update({
      status: "CANCELLED",
      claim_token: null,
      updated_at: now,
      last_error_category: "CANCELLED_BY_STAFF",
      last_error_message: "Cancelled by authorized Admissions staff before send.",
    })
    .eq("id", jobId)
    .eq("institution_id", institutionId)
    .eq("status", "PENDING")
    .select("*")
    .maybeSingle();
  if (error || !data) {
    logger.error("cancelStudentRecordEmailJob failed", { code: error?.code ?? "missing" });
    throw new AppError("CONFLICT", "The email could not be cancelled (it may already be sending).");
  }
  await writeAuditLog({
    institutionId,
    actorUserId: auth.session.user.id,
    actorRole: (auth.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "STUDENT_RECORD_EMAIL_CANCELLED",
    entityType: "ADMISSION_COMMUNICATION_JOB",
    entityId: jobId,
    after: { status: "CANCELLED" },
  });
  return data as AdmissionCommunicationJob;
}

export async function retryCommunicationJob(jobId: string): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data: existing } = await supabase
    .from("admission_communication_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!existing) throw new AppError("NOT_FOUND", "Job was not found.");
  if (!["FAILED", "CANCELLED"].includes(existing.status)) {
    throw new AppError("CONFLICT", "Only failed or cancelled jobs can be retried.");
  }
  if (
    isDiagnosticCommunicationJob(existing as AdmissionCommunicationJob) ||
    isWhatsAppDiagnosticCommunicationJob(existing as AdmissionCommunicationJob)
  ) {
    throw new AppError(
      "CONFLICT",
      "Diagnostic QA jobs cannot be retried. Create a new diagnostic operation instead.",
    );
  }

  if (existing.channel === "WHATSAPP") {
    const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
      institutionId,
      "WHATSAPP",
    );
    const security = parseWhatsAppChannelSecurityConfig(config);
    const accessToken =
      secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
    const phoneNumberId =
      security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";
    const consentBundle = await loadWhatsAppConsentBundle({
      institutionId,
      leadId: existing.lead_id,
    });
    const { data: retryTemplateMeta } = await createServiceRoleClient()
      .from("admission_communication_templates")
      .select("meta_category, meta_status")
      .eq("id", existing.template_id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    const gate = evaluateWhatsAppSendGate({
      channelEnabled: enabled,
      liveEnabled: security.liveEnabled,
      consentStatus: consentBundle.status,
      hasAccessToken: Boolean(accessToken),
      hasPhoneNumberId: Boolean(phoneNumberId),
      metaCategory:
        typeof retryTemplateMeta?.meta_category === "string"
          ? retryTemplateMeta.meta_category
          : null,
      marketingConsentStatus: consentBundle.marketingStatus,
      metaStatus:
        typeof retryTemplateMeta?.meta_status === "string" ? retryTemplateMeta.meta_status : null,
      requireMetaApproved: true,
    });
    if (!gate.allowed) {
      throw new AppError("VALIDATION_ERROR", gate.message);
    }
  }

  const now = new Date().toISOString();
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_communication_jobs")
    .update({
      status: "PENDING",
      claim_token: null,
      next_attempt_at: null,
      retry_attempt_base: existing.attempt_count,
      last_error_category: null,
      last_error_message: null,
      scheduled_for: now,
      updated_at: now,
    })
    .eq("id", jobId)
    .eq("institution_id", institutionId)
    .eq("status", existing.status)
    .eq("attempt_count", existing.attempt_count)
    .select("*")
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("CONFLICT", "Job changed while retrying. Refresh and try again.");
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "COMMUNICATION_JOB_RETRIED",
    entityType: "ADMISSION_COMMUNICATION_JOB",
    entityId: jobId,
    before: {
      status: existing.status,
      attempt_count: existing.attempt_count,
      last_error_category: existing.last_error_category,
    },
    after: { status: "PENDING", retry_attempt_base: existing.attempt_count },
  });
  return data as AdmissionCommunicationJob;
}

/**
 * Cancel a single PENDING WhatsApp job (manual or automation) before claim.
 * CANCELLED jobs are never claimed by admissions_claim_communication_jobs.
 */
export async function cancelPendingWhatsAppJob(
  jobId: string,
  reason = "CANCELLED_BY_STAFF",
): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const { data: existing } = await service
    .from("admission_communication_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!existing) throw new AppError("NOT_FOUND", "Job was not found.");
  if (existing.channel !== "WHATSAPP") {
    throw new AppError("VALIDATION_ERROR", "Only WhatsApp jobs can be cancelled here.");
  }
  if (existing.status !== "PENDING") {
    throw new AppError("CONFLICT", "Only pending WhatsApp jobs can be cancelled.");
  }
  const now = new Date().toISOString();
  const { data, error } = await service
    .from("admission_communication_jobs")
    .update({
      status: "CANCELLED",
      claim_token: null,
      next_attempt_at: null,
      updated_at: now,
      last_error_category: reason.slice(0, 120),
      last_error_message: "WhatsApp job cancelled before send.",
    })
    .eq("id", jobId)
    .eq("institution_id", institutionId)
    .eq("channel", "WHATSAPP")
    .eq("status", "PENDING")
    .select("*")
    .maybeSingle();
  if (error || !data) {
    logger.error("cancelPendingWhatsAppJob failed", { code: error?.code ?? "missing" });
    throw new AppError("CONFLICT", "The WhatsApp job could not be cancelled (it may already be sending).");
  }
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "WHATSAPP_JOB_CANCELLED",
    entityType: "ADMISSION_COMMUNICATION_JOB",
    entityId: jobId,
    after: { status: "CANCELLED", reason: reason.slice(0, 120) },
  });
  return data as AdmissionCommunicationJob;
}

/** Cancel PENDING WhatsApp jobs for one lead (opt-out / consent revocation). */
export async function cancelPendingWhatsAppJobsForLead(input: {
  institutionId: string;
  leadId: string;
  reason: string;
}): Promise<number> {
  const service = createServiceRoleClient();
  const now = new Date().toISOString();
  const { data, error } = await service
    .from("admission_communication_jobs")
    .update({
      status: "CANCELLED",
      claim_token: null,
      next_attempt_at: null,
      updated_at: now,
      last_error_category: input.reason.slice(0, 120),
      last_error_message: "WhatsApp messaging cancelled for recipient.",
    })
    .eq("institution_id", input.institutionId)
    .eq("lead_id", input.leadId)
    .eq("channel", "WHATSAPP")
    .eq("status", "PENDING")
    .select("id");
  if (error) {
    logger.error("cancelPendingWhatsAppJobsForLead failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return Array.isArray(data) ? data.length : 0;
}

export async function insertAutomationJobIdempotent(input: {
  institutionId: string;
  domainEventId: string;
  ruleId: string;
  templateId: string;
  channel: AdmissionCommunicationChannel;
  recipientType: AdmissionCommunicationRecipientType;
  recipientKey: string;
  recipientAddress: string;
  leadId?: string | null;
  applicationId?: string | null;
  scopeId?: string | null;
  delaySeconds?: number;
  triggerSource?: AdmissionCommunicationTriggerSource;
  idempotencyKey?: string;
}): Promise<"created" | "duplicate"> {
  const service = createServiceRoleClient();
  const idempotencyKey = input.idempotencyKey ?? communicationJobIdempotencyKey({
    domainEventId: input.domainEventId,
    ruleId: input.ruleId,
    channel: input.channel,
    recipientKey: input.recipientKey,
  });
  const scheduledFor = new Date(Date.now() + Math.max(input.delaySeconds ?? 0, 0) * 1000).toISOString();
  const baseRow = {
    institution_id: input.institutionId,
    domain_event_id: input.domainEventId,
    rule_id: input.ruleId,
    template_id: input.templateId,
    channel: input.channel,
    status: "PENDING",
    recipient_type: input.recipientType,
    recipient_key: input.recipientKey,
    recipient_address_redacted: redactRecipientAddress(input.recipientAddress, input.channel),
    lead_id: input.leadId ?? null,
    application_id: input.applicationId ?? null,
    idempotency_key: idempotencyKey,
    scheduled_for: scheduledFor,
    trigger_source: input.triggerSource ?? "AUTOMATION",
  };
  const scopedBaseRow = input.scopeId ? { ...baseRow, scope_id: input.scopeId } : baseRow;
  // Prefer classified AUTOMATIC rows when composer migrations are applied; fall back
  // so existing environments without those columns keep working.
  let { error } = await service.from("admission_communication_jobs").insert({
    ...scopedBaseRow,
    origin: "AUTOMATIC",
    message_class: "TRANSACTIONAL",
    module_code: "ADMISSIONS",
  });
  if (
    error &&
    (error.code === "PGRST204" ||
      error.code === "42703" ||
      /origin|message_class|module_code|scope_id/i.test(error.message ?? ""))
  ) {
    ({ error } = await service.from("admission_communication_jobs").insert(scopedBaseRow));
    if (
      error &&
      input.scopeId &&
      (error.code === "PGRST204" || error.code === "42703" || /scope_id/i.test(error.message ?? ""))
    ) {
      ({ error } = await service.from("admission_communication_jobs").insert(baseRow));
    }
  }
  if (error) {
    if (error.code === "23505") return "duplicate";
    logger.error("insertAutomationJobIdempotent failed", { code: error.code });
    throw new Error(`COMMUNICATION_JOB_INSERT_FAILED:${error.code ?? "UNKNOWN"}`);
  }
  return "created";
}

export async function recordCommunicationAttempt(input: {
  institutionId: string;
  jobId: string;
  attemptNumber: number;
  result: "SENT" | "FAILED" | "SKIPPED";
  errorCategory?: string | null;
  errorSummary?: string | null;
  providerMessageId?: string | null;
}) {
  const service = createServiceRoleClient();
  await service.from("admission_communication_attempts").insert({
    institution_id: input.institutionId,
    job_id: input.jobId,
    attempt_number: input.attemptNumber,
    result: input.result,
    error_category: input.errorCategory ?? null,
    error_summary: input.errorSummary ?? null,
    provider_message_id: input.providerMessageId ?? null,
  });
}

export async function updateJobDeliveryStatus(input: {
  institutionId: string;
  providerMessageId: string;
  status: "DELIVERED" | "READ" | "FAILED";
  errorCategory?: string | null;
  errorMessage?: string | null;
}) {
  const service = createServiceRoleClient();
  const { data: existing } = await service
    .from("admission_communication_jobs")
    .select("id, status")
    .eq("institution_id", input.institutionId)
    .eq("provider_message_id", input.providerMessageId)
    .maybeSingle();
  if (!existing) return;

  const current = String(existing.status ?? "");
  // Out-of-order protection: never downgrade READ → DELIVERED; FAILED stays terminal.
  if (current === "READ" && input.status === "DELIVERED") return;
  if (current === "FAILED" && input.status !== "FAILED") return;
  if (current === input.status) {
    // Idempotent timestamp refresh for same status is allowed below.
  } else if (!["SENT", "DELIVERED", "PROCESSING", "READ"].includes(current) && input.status !== "FAILED") {
    return;
  }

  const patch: Record<string, unknown> = {
    status: input.status,
    updated_at: new Date().toISOString(),
  };
  if (input.status === "DELIVERED") patch.delivered_at = new Date().toISOString();
  if (input.status === "READ") {
    patch.read_at = new Date().toISOString();
    if (!existing.status || existing.status === "SENT" || existing.status === "PROCESSING") {
      patch.delivered_at = new Date().toISOString();
    }
  }
  if (input.status === "FAILED") {
    patch.last_error_category = input.errorCategory ?? "PROVIDER_ERROR";
    patch.last_error_message = (input.errorMessage ?? "").slice(0, 500);
  }

  const allowedFrom =
    input.status === "FAILED"
      ? ["SENT", "DELIVERED", "PROCESSING", "READ"]
      : input.status === "READ"
        ? ["SENT", "DELIVERED", "PROCESSING", "READ"]
        : ["SENT", "DELIVERED", "PROCESSING"];

  await service
    .from("admission_communication_jobs")
    .update(patch)
    .eq("id", existing.id)
    .eq("institution_id", input.institutionId)
    .eq("provider_message_id", input.providerMessageId)
    .in("status", allowedFrom);
}

/**
 * Resend delivery callbacks for Admissions email jobs. The caller must have
 * verified the Svix signature. Resend message ids are unique per account, so
 * the job (and its institution) is resolved from the id; only SENT jobs move,
 * and a hard bounce is terminal (never re-claimed).
 */
export async function applyEmailJobDeliveryStatus(input: {
  providerMessageId: string;
  status: "DELIVERED" | "BOUNCED";
}): Promise<"UPDATED" | "NOT_FOUND"> {
  const service = createServiceRoleClient();
  const now = new Date().toISOString();
  const patch: Record<string, unknown> =
    input.status === "DELIVERED"
      ? { status: "DELIVERED", delivered_at: now, updated_at: now }
      : {
          status: "FAILED",
          next_attempt_at: null,
          last_error_category: "PERMANENT_FAILURE",
          last_error_message: "Provider reported a hard bounce.",
          updated_at: now,
        };
  const { data, error } = await service
    .from("admission_communication_jobs")
    .update(patch)
    .eq("channel", "EMAIL")
    .eq("provider_message_id", input.providerMessageId)
    .eq("status", "SENT")
    .select("id");
  if (error || !data || data.length === 0) return "NOT_FOUND";
  return "UPDATED";
}

/**
 * Queues the one-time assessment submission acknowledgment.
 * A failed queue does not undo the submission. The idempotency key stops retries
 * from sending a second email. The body never includes marks or a result.
 */
export async function queueAssessmentSubmittedEmail(input: {
  institutionId: string;
  applicationId: string;
  applicantId: string;
  attemptId: string;
  assessmentName: string;
  submittedAt: string;
}): Promise<"QUEUED" | "ALREADY_QUEUED" | "SKIPPED" | "FAILED"> {
  const template = defaultTemplateByCode("ASSESSMENT_SUBMITTED");
  if (!template) return "FAILED";
  const service = createServiceRoleClient();
  const idempotencyKey = `assessment-submitted:${input.attemptId}`;

  const { data: existing } = await service
    .from("admission_communication_jobs")
    .select("id")
    .eq("institution_id", input.institutionId)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing) return "ALREADY_QUEUED";

  let templateId: string | null = null;
  const { data: found } = await service
    .from("admission_communication_templates")
    .select("id")
    .eq("institution_id", input.institutionId)
    .eq("code", template.code)
    .eq("channel", "EMAIL")
    .eq("active", true)
    .maybeSingle();
  templateId = (found?.id as string | undefined) ?? null;
  if (!templateId) {
    const inserted = await service
      .from("admission_communication_templates")
      .insert({
        institution_id: input.institutionId,
        code: template.code,
        name: template.name,
        channel: "EMAIL",
        active: true,
        subject: template.subject,
        body_text: template.bodyText,
        body_html: null,
        variable_map: {},
      })
      .select("id")
      .maybeSingle();
    if (inserted.error?.code === "23505") {
      const again = await service
        .from("admission_communication_templates")
        .select("id")
        .eq("institution_id", input.institutionId)
        .eq("code", template.code)
        .eq("active", true)
        .maybeSingle();
      templateId = (again.data?.id as string | undefined) ?? null;
    } else if (inserted.error) {
      logger.warn("Assessment acknowledgment template was not installed", { code: inserted.error.code });
      return "SKIPPED";
    } else {
      templateId = (inserted.data?.id as string | undefined) ?? null;
    }
  }
  if (!templateId) return "SKIPPED";

  const applicant = await loadInstitutionApplicant(service, input.institutionId, input.applicantId);
  const email = applicant?.email?.trim();
  if (!email) return "SKIPPED";

  const formattedSubmitted = formatDisplayDateTime(input.submittedAt, {
    timeZone: "UTC",
    fallbackTimeZone: "UTC",
    fallback: "",
  });
  const assessmentAt = formattedSubmitted ? `${formattedSubmitted} UTC` : input.submittedAt;

  const { error } = await service.from("admission_communication_jobs").insert({
    institution_id: input.institutionId,
    domain_event_id: null,
    rule_id: null,
    template_id: templateId,
    channel: "EMAIL",
    status: "PENDING",
    recipient_type: "APPLICANT",
    recipient_key: `applicant:${input.applicantId}:email`,
    recipient_address_redacted: redactRecipientAddress(email, "EMAIL"),
    lead_id: null,
    application_id: input.applicationId,
    idempotency_key: idempotencyKey,
    scheduled_for: new Date().toISOString(),
    trigger_source: "MANUAL" satisfies AdmissionCommunicationTriggerSource,
    variable_overrides: sanitizeVariableOverrides({
      assessment_name: input.assessmentName.slice(0, 200),
      assessment_at: assessmentAt,
    }),
  });
  if (error?.code === "23505") return "ALREADY_QUEUED";
  if (error) {
    logger.warn("Assessment acknowledgment was not queued", { code: error.code });
    return "FAILED";
  }
  return "QUEUED";
}
