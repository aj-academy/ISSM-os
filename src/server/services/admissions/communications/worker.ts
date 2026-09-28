import "server-only";

import {
  isPermanentCommunicationFailure,
  isRetryableCommunicationFailure,
  renderTemplate,
  safeCommunicationErrorMessage,
} from "@/lib/admissions/communications/policy";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { sendCommunicationEmail } from "@/server/services/admissions/communications/email-adapter";
import {
  createAdmissionCommunicationJobQueue,
  recordCommunicationAttempt,
  type AdmissionCommunicationJobClaimed,
} from "@/server/services/admissions/communications/jobs";
import { sendWhatsAppTemplate } from "@/server/services/admissions/communications/whatsapp";
import type { AdmissionCommunicationTemplate } from "@/types/admissions";

export type CommunicationWorkerSummary = {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
};

async function loadTemplate(
  institutionId: string,
  templateId: string,
): Promise<AdmissionCommunicationTemplate | null> {
  const service = createServiceRoleClient();
  const { data } = await service
    .from("admission_communication_templates")
    .select("*")
    .eq("id", templateId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  return (data as AdmissionCommunicationTemplate | null) ?? null;
}

async function resolveDeliveryAddress(job: AdmissionCommunicationJobClaimed): Promise<string | null> {
  const service = createServiceRoleClient();
  if (job.recipient_key.startsWith("custom:")) {
    const email = job.recipient_key.slice("custom:".length).trim();
    return email || null;
  }
  if (job.recipient_key.startsWith("lead:") && job.lead_id) {
    const { data: lead } = await service
      .from("admission_leads")
      .select("mobile, email")
      .eq("id", job.lead_id)
      .eq("institution_id", job.institution_id)
      .maybeSingle();
    if (!lead) return null;
    return job.channel === "WHATSAPP" ? lead.mobile : lead.email;
  }
  if (job.recipient_key.startsWith("applicant:")) {
    const applicantId = job.recipient_key.split(":")[1];
    if (!applicantId) return null;
    const { data: applicant } = await service
      .from("admission_applicants")
      .select("mobile, email")
      .eq("id", applicantId)
      .eq("institution_id", job.institution_id)
      .maybeSingle();
    if (!applicant) return null;
    return job.channel === "WHATSAPP" ? applicant.mobile : applicant.email;
  }
  if (job.recipient_key.startsWith("counsellor:")) {
    const userId = job.recipient_key.split(":")[1];
    if (!userId) return null;
    const { data: user } = await service.from("users").select("email").eq("id", userId).maybeSingle();
    return user?.email ?? null;
  }
  return null;
}

async function buildTemplateVars(job: AdmissionCommunicationJobClaimed) {
  const service = createServiceRoleClient();
  const vars: Record<string, string | null | undefined> = {
    event_type: job.trigger_source,
    status: job.status,
  };
  if (job.lead_id) {
    const { data: lead } = await service
      .from("admission_leads")
      .select("first_name, last_name")
      .eq("id", job.lead_id)
      .maybeSingle();
    if (lead) vars.lead_name = `${lead.first_name ?? ""} ${lead.last_name ?? ""}`.trim();
  }
  if (job.application_id) {
    const { data: app } = await service
      .from("admission_applications")
      .select("application_number, applicant_id")
      .eq("id", job.application_id)
      .maybeSingle();
    if (app) {
      vars.application_number = app.application_number;
      if (app.applicant_id) {
        const { data: applicant } = await service
          .from("admission_applicants")
          .select("first_name, last_name")
          .eq("id", app.applicant_id)
          .maybeSingle();
        if (applicant) {
          vars.applicant_name = `${applicant.first_name ?? ""} ${applicant.last_name ?? ""}`.trim();
        }
      }
    }
  }
  return vars;
}

async function processOneJob(job: AdmissionCommunicationJobClaimed) {
  const queue = createAdmissionCommunicationJobQueue();
  const template = await loadTemplate(job.institution_id, job.template_id);
  if (!template || !template.active) {
    await recordCommunicationAttempt({
      institutionId: job.institution_id,
      jobId: job.id,
      attemptNumber: job.attempt_count,
      result: "SKIPPED",
      errorCategory: "CONFIG_ERROR",
      errorSummary: "Template missing or inactive",
    });
    await queue.complete(job, { skipped: true });
    return "skipped" as const;
  }

  const address = await resolveDeliveryAddress(job);
  if (!address) {
    await recordCommunicationAttempt({
      institutionId: job.institution_id,
      jobId: job.id,
      attemptNumber: job.attempt_count,
      result: "FAILED",
      errorCategory: "INVALID_DATA",
      errorSummary: "Recipient address unavailable",
    });
    await queue.fail(job, {
      retryable: false,
      category: "INVALID_DATA",
      message: "Recipient address unavailable",
    });
    return "failed" as const;
  }

  const vars = await buildTemplateVars(job);

  if (job.channel === "WHATSAPP") {
    if (!template.whatsapp_template_name) {
      await queue.fail(job, {
        retryable: false,
        category: "CONFIG_ERROR",
        message: "WhatsApp template name is not set",
      });
      return "failed" as const;
    }
    const bodyParams = Object.values(template.variable_map ?? {})
      .map((key) => renderTemplate(`{{${key}}}`, vars))
      .filter(Boolean);
    const result = await sendWhatsAppTemplate({
      institutionId: job.institution_id,
      to: address,
      templateName: template.whatsapp_template_name,
      languageCode: template.whatsapp_language ?? "en",
      bodyParameters: bodyParams,
    });
    if (result.ok) {
      await recordCommunicationAttempt({
        institutionId: job.institution_id,
        jobId: job.id,
        attemptNumber: job.attempt_count,
        result: "SENT",
        providerMessageId: result.providerMessageId,
      });
      await queue.complete(job, { providerMessageId: result.providerMessageId });
      return "sent" as const;
    }
    await recordCommunicationAttempt({
      institutionId: job.institution_id,
      jobId: job.id,
      attemptNumber: job.attempt_count,
      result: "FAILED",
      errorCategory: result.category,
      errorSummary: safeCommunicationErrorMessage(result.message),
    });
    await queue.fail(job, {
      retryable:
        isRetryableCommunicationFailure(result.category) &&
        !isPermanentCommunicationFailure(result.category),
      category: result.category,
      message: safeCommunicationErrorMessage(result.message),
    });
    return "failed" as const;
  }

  const result = await sendCommunicationEmail({
    to: address,
    template,
    vars,
    idempotencyKey: job.idempotency_key,
  });
  if (result.ok) {
    await recordCommunicationAttempt({
      institutionId: job.institution_id,
      jobId: job.id,
      attemptNumber: job.attempt_count,
      result: "SENT",
      providerMessageId: result.providerMessageId,
    });
    await queue.complete(job, { providerMessageId: result.providerMessageId });
    return "sent" as const;
  }
  await recordCommunicationAttempt({
    institutionId: job.institution_id,
    jobId: job.id,
    attemptNumber: job.attempt_count,
    result: "FAILED",
    errorCategory: result.category,
    errorSummary: safeCommunicationErrorMessage(result.message),
  });
  await queue.fail(job, {
    retryable:
      isRetryableCommunicationFailure(result.category) &&
      !isPermanentCommunicationFailure(result.category),
    category: result.category,
    message: safeCommunicationErrorMessage(result.message),
  });
  return "failed" as const;
}

export async function processClaimedJobs(options: { limit?: number } = {}): Promise<CommunicationWorkerSummary> {
  const queue = createAdmissionCommunicationJobQueue();
  const claimed = await queue.claim({ limit: options.limit ?? 25 });
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const job of claimed) {
    try {
      const outcome = await processOneJob(job);
      if (outcome === "sent") sent += 1;
      else if (outcome === "skipped") skipped += 1;
      else failed += 1;
    } catch (error) {
      failed += 1;
      await queue.fail(job, {
        retryable: true,
        category: "INTERNAL_ERROR",
        message: safeCommunicationErrorMessage(error instanceof Error ? error.message : "Worker error"),
      });
    }
  }
  return { claimed: claimed.length, sent, failed, skipped };
}
