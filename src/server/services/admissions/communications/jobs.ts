import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_COMMUNICATION_MAX_ATTEMPTS,
  ADMISSION_COMMUNICATION_STALE_SECONDS,
  communicationJobIdempotencyKey,
  type AdmissionCommunicationChannel,
  type AdmissionCommunicationRecipientType,
} from "@/lib/admissions/communications/policy";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type {
  AdmissionCommunicationJob,
  AdmissionCommunicationJobStatus,
  AdmissionCommunicationTriggerSource,
} from "@/types/admissions";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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
      job: Pick<AdmissionCommunicationJob, "id" | "claim_token">,
      failure: { retryable: boolean; category: string; message: string },
    ) {
      if (!job.claim_token) return false;
      const { data, error } = await client.rpc("admissions_fail_communication_job", {
        p_job_id: job.id,
        p_claim_token: job.claim_token,
        p_retryable: failure.retryable,
        p_error_category: failure.category,
        p_error_message: failure.message,
        p_max_attempts: ADMISSION_COMMUNICATION_MAX_ATTEMPTS,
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

export async function createManualJob(input: {
  templateId: string;
  channel: AdmissionCommunicationChannel;
  recipientType: AdmissionCommunicationRecipientType;
  recipientKey: string;
  recipientAddress: string;
  leadId?: string | null;
  applicationId?: string | null;
  scheduledFor?: string | null;
}): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: template } = await supabase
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

  const idempotencyKey = `manual:${input.templateId}:${input.recipientKey}:${Date.now()}`;
  const { data, error } = await supabase
    .from("admission_communication_jobs")
    .insert({
      institution_id: institutionId,
      domain_event_id: null,
      rule_id: null,
      template_id: input.templateId,
      channel: input.channel,
      status: "PENDING",
      recipient_type: input.recipientType,
      recipient_key: input.recipientKey,
      recipient_address_redacted: redactRecipientAddress(input.recipientAddress, input.channel),
      lead_id: input.leadId ?? null,
      application_id: input.applicationId ?? null,
      idempotency_key: idempotencyKey,
      scheduled_for: input.scheduledFor ?? new Date().toISOString(),
      trigger_source: "MANUAL" satisfies AdmissionCommunicationTriggerSource,
    })
    .select("*")
    .single();
  if (error) {
    logger.error("createManualJob failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data as AdmissionCommunicationJob;
}

export async function retryCommunicationJob(jobId: string): Promise<AdmissionCommunicationJob> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  const { data: existing } = await supabase
    .from("admission_communication_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!existing) throw new AppError("NOT_FOUND", "Job was not found.");
  if (!["FAILED", "CANCELLED"].includes(existing.status)) {
    throw new AppError("CONFLICT", "Only failed or cancelled jobs can be retried.");
  }

  const { data, error } = await supabase
    .from("admission_communication_jobs")
    .update({
      status: "PENDING",
      claim_token: null,
      next_attempt_at: null,
      last_error_category: null,
      last_error_message: null,
      scheduled_for: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Job was not found.");
  return data as AdmissionCommunicationJob;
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
  delaySeconds?: number;
  triggerSource?: AdmissionCommunicationTriggerSource;
}): Promise<"created" | "duplicate"> {
  const service = createServiceRoleClient();
  const idempotencyKey = communicationJobIdempotencyKey({
    domainEventId: input.domainEventId,
    ruleId: input.ruleId,
    channel: input.channel,
    recipientKey: input.recipientKey,
  });
  const scheduledFor = new Date(Date.now() + Math.max(input.delaySeconds ?? 0, 0) * 1000).toISOString();
  const { error } = await service.from("admission_communication_jobs").insert({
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
  });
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
  const patch: Record<string, unknown> = {
    status: input.status,
    updated_at: new Date().toISOString(),
  };
  if (input.status === "DELIVERED") patch.delivered_at = new Date().toISOString();
  if (input.status === "READ") patch.read_at = new Date().toISOString();
  if (input.status === "FAILED") {
    patch.last_error_category = input.errorCategory ?? "PROVIDER_ERROR";
    patch.last_error_message = (input.errorMessage ?? "").slice(0, 500);
  }
  await service
    .from("admission_communication_jobs")
    .update(patch)
    .eq("institution_id", input.institutionId)
    .eq("provider_message_id", input.providerMessageId)
    .in("status", ["SENT", "DELIVERED", "PROCESSING"]);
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
