import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import {
  getServerEnv,
  isOutboundEmailConfigured,
  isSmtpConfigured,
  resolveEmailProviderKind,
} from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS,
  ADMISSION_EMAIL_DIAGNOSTIC_RATE_LIMIT_PER_HOUR,
  ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE,
  diagnosticJobIdempotencyKey,
  isDiagnosticOperationKey,
  isDiagnosticRecipientAllowed,
  normalizeDiagnosticRecipient,
  resolveDiagnosticRecipientAllowlist,
  type DiagnosticRecipientEntry,
} from "@/lib/admissions/communications/email-diagnostics-policy";
import { renderTemplate } from "@/lib/admissions/communications/policy";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { ensureDiagnosticEmailTemplate } from "@/server/services/admissions/communications/default-templates";
import { redactRecipientAddress } from "@/server/services/admissions/communications/jobs";
import type { AdmissionCommunicationJob } from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function diagnosticAllowlistEnv() {
  return getServerEnv().ADMISSIONS_EMAIL_DIAGNOSTIC_ALLOWLIST;
}

export type EmailDiagnosticsStatus = {
  providerKind: ReturnType<typeof resolveEmailProviderKind>;
  outboundConfigured: boolean;
  smtpConfigured: boolean;
  /** Exact approved emails (selection values). */
  approvedRecipients: readonly string[];
  /** Admin-facing labeled entries for the selection UI. */
  approvedRecipientEntries: readonly DiagnosticRecipientEntry[];
  templateCode: typeof ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE;
  templateId: string | null;
  templateActive: boolean;
  previewSubject: string | null;
  previewBody: string | null;
  lastJob: AdmissionCommunicationJob | null;
  /** Newest diagnostic jobs for this institution (read-only history). */
  recentJobs: AdmissionCommunicationJob[];
  rateLimitPerHour: number;
};

export async function getEmailDiagnosticsStatus(): Promise<EmailDiagnosticsStatus> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: institution } = await supabase
    .from("institutions")
    .select("id, name")
    .eq("id", institutionId)
    .maybeSingle();

  // Read-only status: never seed templates on page load. SMTP_LIVE_QA is created
  // only from queueEmailDiagnosticJob after explicit operator confirmSend.
  const { data: template } = await supabase
    .from("admission_communication_templates")
    .select("id, code, subject, body_text, channel, active")
    .eq("institution_id", institutionId)
    .eq("code", ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE)
    .eq("channel", "EMAIL")
    .maybeSingle();

  const vars = { institution_name: institution?.name ?? null };
  const previewSubject = template
    ? renderTemplate(template.subject ?? "", vars)
    : null;
  const previewBody = template
    ? renderTemplate(template.body_text ?? "", vars)
    : null;

  const { data: recentJobsRaw } = await supabase
    .from("admission_communication_jobs")
    .select("*")
    .eq("institution_id", institutionId)
    .eq("trigger_source", "DIAGNOSTIC")
    .order("created_at", { ascending: false })
    .limit(10);

  const recentJobs = (recentJobsRaw ?? []) as AdmissionCommunicationJob[];

  const approvedRecipientEntries = resolveDiagnosticRecipientAllowlist(diagnosticAllowlistEnv());

  return {
    providerKind: resolveEmailProviderKind(),
    outboundConfigured: isOutboundEmailConfigured(),
    smtpConfigured: isSmtpConfigured(),
    approvedRecipients: approvedRecipientEntries.map((e) => e.email),
    approvedRecipientEntries,
    templateCode: ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE,
    templateId: template?.id ?? null,
    templateActive: Boolean(template?.active),
    previewSubject,
    previewBody,
    lastJob: recentJobs[0] ?? null,
    recentJobs,
    rateLimitPerHour: ADMISSION_EMAIL_DIAGNOSTIC_RATE_LIMIT_PER_HOUR,
  };
}

export type QueueEmailDiagnosticInput = {
  /** Client-generated UUID — retries of the same HTTP request reuse this key. */
  operationKey: string;
  /** Must match allowlist exactly (case-insensitive). */
  recipientEmail: string;
  /** Explicit operator confirmation. */
  confirmSend: boolean;
};

export type QueueEmailDiagnosticResult = {
  job: AdmissionCommunicationJob;
  created: boolean;
  duplicate: boolean;
};

/**
 * Queues exactly one DIAGNOSTIC EMAIL job for an allowlisted internal mailbox.
 * Idempotent on (institution_id, qa-diagnostic:{operationKey}).
 */
export async function queueEmailDiagnosticJob(
  input: QueueEmailDiagnosticInput,
): Promise<QueueEmailDiagnosticResult> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;

  if (!input.confirmSend) {
    throw new AppError("VALIDATION_ERROR", "Confirm that you intend to send the diagnostic email.", {
      fieldErrors: { confirmSend: "Confirmation is required." },
    });
  }

  const operationKey = String(input.operationKey ?? "").trim();
  if (!isDiagnosticOperationKey(operationKey)) {
    throw new AppError("VALIDATION_ERROR", "A valid diagnostic operation key is required.", {
      fieldErrors: { operationKey: "Provide a UUID operation key." },
    });
  }

  const recipient = normalizeDiagnosticRecipient(input.recipientEmail);
  if (!isDiagnosticRecipientAllowed(recipient, diagnosticAllowlistEnv())) {
    throw new AppError("FORBIDDEN", "Recipient is not on the approved diagnostic QA allowlist.", {
      fieldErrors: {
        recipientEmail: "Only explicitly approved QA addresses are allowed (no wildcards).",
      },
    });
  }

  const seed = await ensureDiagnosticEmailTemplate(institutionId);
  if (seed.status === "missing_definition" || seed.status === "inactive") {
    throw new AppError(
      "CONFLICT",
      `Active template ${ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE} was not found for this institution.`,
    );
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: template } = await supabase
    .from("admission_communication_templates")
    .select("id, code, channel, active")
    .eq("institution_id", institutionId)
    .eq("code", ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE)
    .eq("channel", "EMAIL")
    .maybeSingle();

  if (!template?.active) {
    throw new AppError(
      "CONFLICT",
      `Active template ${ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE} was not found for this institution.`,
    );
  }

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentCount, error: countError } = await supabase
    .from("admission_communication_jobs")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("trigger_source", "DIAGNOSTIC")
    .gte("created_at", since);
  if (countError) {
    logger.error("email diagnostic rate-limit count failed", { code: countError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if ((recentCount ?? 0) >= ADMISSION_EMAIL_DIAGNOSTIC_RATE_LIMIT_PER_HOUR) {
    throw new AppError(
      "RATE_LIMITED",
      `Diagnostic email rate limit reached (${ADMISSION_EMAIL_DIAGNOSTIC_RATE_LIMIT_PER_HOUR} per hour).`,
    );
  }

  const idempotencyKey = diagnosticJobIdempotencyKey(operationKey);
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
      action: "COMMUNICATION_DIAGNOSTIC_DUPLICATE",
      entityType: "ADMISSION_COMMUNICATION_JOB",
      entityId: existing.id,
      after: {
        operation_key: operationKey,
        recipient_redacted: redactRecipientAddress(recipient, "EMAIL"),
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
      channel: "EMAIL",
      status: "PENDING",
      recipient_type: "CUSTOM_EMAIL",
      recipient_key: `custom:${recipient}`,
      recipient_address_redacted: redactRecipientAddress(recipient, "EMAIL"),
      lead_id: null,
      application_id: null,
      idempotency_key: idempotencyKey,
      max_attempts: ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS,
      scheduled_for: now,
      trigger_source: "DIAGNOSTIC",
      variable_overrides: {},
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
    logger.error("queueEmailDiagnosticJob insert failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "COMMUNICATION_DIAGNOSTIC_QUEUED",
    entityType: "ADMISSION_COMMUNICATION_JOB",
    entityId: (data as AdmissionCommunicationJob).id,
    after: {
      operation_key: operationKey,
      template_code: ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE,
      template_id: template.id,
      recipient_redacted: redactRecipientAddress(recipient, "EMAIL"),
      max_attempts: ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS,
      trigger_source: "DIAGNOSTIC",
      mailbox_kind: resolveDiagnosticRecipientAllowlist(diagnosticAllowlistEnv()).find(
        (e) => e.email === recipient,
      )?.mailboxKind,
    },
  });

  return {
    job: data as AdmissionCommunicationJob,
    created: true,
    duplicate: false,
  };
}
