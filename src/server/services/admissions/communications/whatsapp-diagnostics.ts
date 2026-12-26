import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { getServerEnv } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { renderTemplate } from "@/lib/admissions/communications/policy";
import {
  ADMISSION_WHATSAPP_DIAGNOSTIC_MAX_ATTEMPTS,
  ADMISSION_WHATSAPP_DIAGNOSTIC_RATE_LIMIT_PER_HOUR,
  ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE,
  isWhatsAppDiagnosticOperationKey,
  isWhatsAppDiagnosticRecipientAllowed,
  normalizeWhatsAppDiagnosticRecipient,
  resolveWhatsAppDiagnosticAllowlist,
  whatsappDiagnosticJobIdempotencyKey,
  type WhatsAppDiagnosticRecipientEntry,
} from "@/lib/admissions/communications/whatsapp-diagnostics-policy";
import {
  evaluateWhatsAppSendGate,
  parseWhatsAppChannelSecurityConfig,
} from "@/lib/admissions/communications/whatsapp-security";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import { redactRecipientAddress } from "@/server/services/admissions/communications/jobs";
import type { AdmissionCommunicationJob } from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function diagnosticAllowlistEnv() {
  return getServerEnv().ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST;
}

export type WhatsAppDiagnosticsStatus = {
  channelEnabled: boolean;
  liveEnabled: boolean;
  secretsConfigured: boolean;
  approvedRecipients: readonly string[];
  approvedRecipientEntries: readonly WhatsAppDiagnosticRecipientEntry[];
  templateCode: typeof ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE;
  templateId: string | null;
  templateActive: boolean;
  whatsappTemplateName: string | null;
  previewBody: string | null;
  lastJob: AdmissionCommunicationJob | null;
  recentJobs: AdmissionCommunicationJob[];
  rateLimitPerHour: number;
};

export async function getWhatsAppDiagnosticsStatus(): Promise<WhatsAppDiagnosticsStatus> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";

  const { data: institution } = await supabase
    .from("institutions")
    .select("id, name")
    .eq("id", institutionId)
    .maybeSingle();

  const { data: template } = await supabase
    .from("admission_communication_templates")
    .select("id, code, body_text, channel, active, whatsapp_template_name, variable_map")
    .eq("institution_id", institutionId)
    .eq("code", ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE)
    .eq("channel", "WHATSAPP")
    .maybeSingle();

  const vars = { institution_name: institution?.name ?? null };
  const previewBody = template ? renderTemplate(template.body_text ?? "", vars) : null;

  const { data: recentJobsRaw } = await supabase
    .from("admission_communication_jobs")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("channel", "WHATSAPP")
    .eq("trigger_source", "DIAGNOSTIC")
    .order("created_at", { ascending: false })
    .limit(10);

  const recentJobs = (recentJobsRaw ?? []) as AdmissionCommunicationJob[];
  const approvedRecipientEntries = resolveWhatsAppDiagnosticAllowlist(diagnosticAllowlistEnv());

  return {
    channelEnabled: enabled,
    liveEnabled: security.liveEnabled,
    secretsConfigured: Boolean(accessToken && phoneNumberId),
    approvedRecipients: approvedRecipientEntries.map((e) => e.display),
    approvedRecipientEntries,
    templateCode: ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE,
    templateId: template?.id ?? null,
    templateActive: Boolean(template?.active),
    whatsappTemplateName: template?.whatsapp_template_name ?? null,
    previewBody,
    lastJob: recentJobs[0] ?? null,
    recentJobs,
    rateLimitPerHour: ADMISSION_WHATSAPP_DIAGNOSTIC_RATE_LIMIT_PER_HOUR,
  };
}

export type QueueWhatsAppDiagnosticInput = {
  operationKey: string;
  recipientMobile: string;
  confirmSend: boolean;
  confirmTestConsent: boolean;
};

export type QueueWhatsAppDiagnosticResult = {
  job: AdmissionCommunicationJob;
  created: boolean;
  duplicate: boolean;
};

/**
 * Queues exactly one DIAGNOSTIC WhatsApp template job for an allowlisted staff handset.
 * Never accepts unrestricted numbers. Never uses student leads.
 */
export async function queueWhatsAppDiagnosticJob(
  input: QueueWhatsAppDiagnosticInput,
): Promise<QueueWhatsAppDiagnosticResult> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;

  if (!input.confirmSend) {
    throw new AppError("VALIDATION_ERROR", "Confirm that you intend to send the diagnostic WhatsApp.", {
      fieldErrors: { confirmSend: "Confirmation is required." },
    });
  }
  if (!input.confirmTestConsent) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Confirm that the handset owner consented to this diagnostic test message.",
      { fieldErrors: { confirmTestConsent: "Test consent confirmation is required." } },
    );
  }

  const operationKey = String(input.operationKey ?? "").trim();
  if (!isWhatsAppDiagnosticOperationKey(operationKey)) {
    throw new AppError("VALIDATION_ERROR", "A valid diagnostic operation key is required.", {
      fieldErrors: { operationKey: "Provide a UUID operation key." },
    });
  }

  const recipient = normalizeWhatsAppDiagnosticRecipient(input.recipientMobile);
  if (!recipient || !isWhatsAppDiagnosticRecipientAllowed(recipient, diagnosticAllowlistEnv())) {
    throw new AppError("FORBIDDEN", "Recipient is not on the approved WhatsApp diagnostic allowlist.", {
      fieldErrors: {
        recipientMobile: "Only explicitly approved staff QA numbers are allowed (no wildcards).",
      },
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
  const gate = evaluateWhatsAppSendGate({
    channelEnabled: enabled,
    liveEnabled: security.liveEnabled,
    consentStatus: null,
    hasAccessToken: Boolean(accessToken),
    hasPhoneNumberId: Boolean(phoneNumberId),
    diagnosticExplicitConsent: true,
  });
  if (!gate.allowed) {
    throw new AppError("VALIDATION_ERROR", gate.message);
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: template } = await supabase
    .from("admission_communication_templates")
    .select("id, code, channel, active, whatsapp_template_name")
    .eq("institution_id", institutionId)
    .eq("code", ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE)
    .eq("channel", "WHATSAPP")
    .maybeSingle();

  if (!template?.active || !template.whatsapp_template_name) {
    throw new AppError(
      "CONFLICT",
      `Active WhatsApp template ${ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE} with a Meta template name was not found.`,
    );
  }

  const { evaluateWhatsAppQaDiagnosticOnlyOutbound } = await import(
    "@/server/services/admissions/communications/whatsapp-qa-diagnostic-only"
  );
  const qaGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
    isSessionMessage: false,
    triggerSource: "DIAGNOSTIC",
    templateCode: template.code ?? ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE,
    phoneNumberId,
    recipientMobile: recipient,
  });
  if (!qaGate.allowed) {
    throw new AppError("FORBIDDEN", qaGate.message);
  }

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentCount, error: countError } = await supabase
    .from("admission_communication_jobs")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("channel", "WHATSAPP")
    .eq("trigger_source", "DIAGNOSTIC")
    .gte("created_at", since);
  if (countError) {
    logger.error("whatsapp diagnostic rate-limit count failed", { code: countError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if ((recentCount ?? 0) >= ADMISSION_WHATSAPP_DIAGNOSTIC_RATE_LIMIT_PER_HOUR) {
    throw new AppError(
      "RATE_LIMITED",
      `WhatsApp diagnostic rate limit reached (${ADMISSION_WHATSAPP_DIAGNOSTIC_RATE_LIMIT_PER_HOUR} per hour).`,
    );
  }

  const idempotencyKey = whatsappDiagnosticJobIdempotencyKey(operationKey);
  const service = createServiceRoleClient();

  const { data: existing } = await service
    .from("admission_communication_jobs")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing) {
    await writeAuditLog({
      institutionId,
      actorUserId: ctx.session.user.id,
      actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
      action: "WHATSAPP_DIAGNOSTIC_DUPLICATE",
      entityType: "ADMISSION_COMMUNICATION_JOB",
      entityId: existing.id,
      after: {
        operation_key: operationKey,
        recipient_redacted: redactRecipientAddress("+" + recipient, "WHATSAPP"),
        duplicate: true,
      },
    });
    return {
      job: existing as AdmissionCommunicationJob,
      created: false,
      duplicate: true,
    };
  }

  const now = new Date().toISOString();
  const { data, error } = await service
    .from("admission_communication_jobs")
    .insert({
      institution_id: institutionId,
      domain_event_id: null,
      rule_id: null,
      template_id: template.id,
      channel: "WHATSAPP",
      status: "PENDING",
      recipient_type: "CUSTOM_EMAIL",
      recipient_key: `custom:+${recipient}`,
      recipient_address_redacted: redactRecipientAddress("+" + recipient, "WHATSAPP"),
      lead_id: null,
      application_id: null,
      idempotency_key: idempotencyKey,
      max_attempts: ADMISSION_WHATSAPP_DIAGNOSTIC_MAX_ATTEMPTS,
      scheduled_for: now,
      trigger_source: "DIAGNOSTIC",
      variable_overrides: {},
      created_by_user_id: ctx.session.user.id,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      const { data: raced } = await service
        .from("admission_communication_jobs")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (raced) {
        return {
          job: raced as AdmissionCommunicationJob,
          created: false,
          duplicate: true,
        };
      }
    }
    logger.error("queueWhatsAppDiagnosticJob insert failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "WHATSAPP_DIAGNOSTIC_QUEUED",
    entityType: "ADMISSION_COMMUNICATION_JOB",
    entityId: (data as AdmissionCommunicationJob).id,
    after: {
      operation_key: operationKey,
      template_code: ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE,
      template_id: template.id,
      recipient_redacted: redactRecipientAddress("+" + recipient, "WHATSAPP"),
      max_attempts: ADMISSION_WHATSAPP_DIAGNOSTIC_MAX_ATTEMPTS,
      trigger_source: "DIAGNOSTIC",
      test_consent: true,
      live_enabled: security.liveEnabled,
    },
  });

  return {
    job: data as AdmissionCommunicationJob,
    created: true,
    duplicate: false,
  };
}
