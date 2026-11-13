"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import {
  ensureDefaultCommunicationChannels,
  upsertCommunicationChannelConfig,
  upsertCommunicationChannelSecrets,
} from "@/server/services/admissions/communications/channels";
import {
  createManualJob,
  listCommunicationJobs,
  retryCommunicationJob,
} from "@/server/services/admissions/communications/jobs";
import { queueEmailDiagnosticJob } from "@/server/services/admissions/communications/email-diagnostics";
import { ensureDefaultAdmissionsAutomationRules } from "@/server/services/admissions/communications/default-automation-rules";
import { ensureDefaultAdmissionsReminderRules } from "@/server/services/admissions/communications/default-reminder-rules";
import { ensureDefaultAdmissionsTemplates } from "@/server/services/admissions/communications/default-templates";
import {
  createAutomationRule,
  setAutomationRuleEnabled,
  updateAutomationRule,
} from "@/server/services/admissions/communications/rules";
import {
  createCommunicationTemplate,
  updateCommunicationTemplate,
} from "@/server/services/admissions/communications/templates";
import { resumeStaleImportBatch } from "@/server/services/admissions/communications/import-recovery";
import type {
  AdmissionCommunicationChannel,
  AdmissionCommunicationRecipientType,
} from "@/types/admissions";

export type AdmissionsCommunicationsActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const BASE = "/admissions/automation";

function revalidateAutomationPaths() {
  revalidatePath(BASE);
  revalidatePath(`${BASE}/rules`);
  revalidatePath(`${BASE}/templates`);
  revalidatePath(`${BASE}/channels`);
  revalidatePath(`${BASE}/operations`);
  revalidatePath(`${BASE}/diagnostics`);
  revalidatePath("/admissions/imports");
  revalidatePath("/admissions/leads");
  revalidatePath("/admissions/applications");
}

export async function ensureCommunicationChannelsAction(): Promise<AdmissionsCommunicationsActionResult> {
  try {
    await ensureDefaultCommunicationChannels();
    revalidateAutomationPaths();
    return { ok: true, message: "Channels ready." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function installDefaultAdmissionsTemplatesAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const institutionId = String(formData.get("institutionId") ?? "");
    const result = await ensureDefaultAdmissionsTemplates(institutionId);
    const rules = await ensureDefaultAdmissionsReminderRules(institutionId);
    const automation = await ensureDefaultAdmissionsAutomationRules(institutionId);
    revalidateAutomationPaths();
    const templateMessage =
      result.created.length > 0
        ? `Installed ${result.created.length} default template(s). ${result.existing.length} already existed.`
        : "All default templates are already installed.";
    const ruleMessage =
      rules.created.length > 0
        ? `Installed ${rules.created.length} default reminder rule(s).`
        : "Default reminder rules are already installed.";
    const automationMessage =
      automation.created.length > 0
        ? `Installed ${automation.created.length} default event rule(s).`
        : "Default event automation rules are already installed.";
    const skippedMessage =
      rules.skipped.length + automation.skipped.length > 0
        ? ` ${rules.skipped.length + automation.skipped.length} rule(s) skipped because their template is missing or inactive.`
        : "";
    return {
      ok: true,
      message: `${templateMessage} ${ruleMessage} ${automationMessage}${skippedMessage}`,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveCommunicationTemplateAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const templateId = String(formData.get("templateId") ?? "").trim();
    const name = String(formData.get("name") ?? "");
    const channel = String(formData.get("channel") ?? "") as AdmissionCommunicationChannel;
    const subject = String(formData.get("subject") ?? "");
    const bodyText = String(formData.get("bodyText") ?? "");
    const bodyHtml = String(formData.get("bodyHtml") ?? "");
    const whatsappTemplateName = String(formData.get("whatsappTemplateName") ?? "");
    const whatsappLanguage = String(formData.get("whatsappLanguage") ?? "en");
    const active = String(formData.get("active") ?? "true") === "true";

    if (templateId) {
      await updateCommunicationTemplate({
        templateId,
        name,
        subject,
        bodyText,
        bodyHtml,
        whatsappTemplateName,
        whatsappLanguage,
        active,
      });
    } else {
      await createCommunicationTemplate({
        name,
        channel,
        subject,
        bodyText,
        bodyHtml,
        whatsappTemplateName,
        whatsappLanguage,
        active,
      });
    }
    revalidateAutomationPaths();
    return { ok: true, message: "Template saved." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveAutomationRuleAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const ruleId = String(formData.get("ruleId") ?? "").trim();
    const name = String(formData.get("name") ?? "");
    const eventType = String(formData.get("eventType") ?? "");
    const channel = String(formData.get("channel") ?? "") as AdmissionCommunicationChannel;
    const templateId = String(formData.get("templateId") ?? "");
    const recipientType = String(
      formData.get("recipientType") ?? "",
    ) as AdmissionCommunicationRecipientType;
    const delaySeconds = Number(formData.get("delaySeconds") ?? 0);
    const enabled = String(formData.get("enabled") ?? "false") === "true";
    const customEmail = String(formData.get("customEmail") ?? "").trim();
    const reminderKind = String(formData.get("reminderKind") ?? "").trim();
    const reminderOffset = String(formData.get("reminderOffsetMinutes") ?? "").trim();
    const conditions: Record<string, unknown> = {};
    if (customEmail) conditions.custom_email = customEmail;
    if (reminderKind) conditions.reminder_kind = reminderKind;
    if (reminderOffset) conditions.reminder_offset_minutes = Number(reminderOffset);

    if (ruleId) {
      await updateAutomationRule({
        ruleId,
        name,
        templateId,
        recipientType,
        conditions,
        delaySeconds,
        enabled,
      });
    } else {
      await createAutomationRule({
        name,
        eventType,
        channel,
        templateId,
        recipientType,
        conditions,
        delaySeconds,
        enabled,
      });
    }
    revalidateAutomationPaths();
    return { ok: true, message: "Rule saved." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function toggleAutomationRuleAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const ruleId = String(formData.get("ruleId") ?? "");
    const enabled = String(formData.get("enabled") ?? "false") === "true";
    await setAutomationRuleEnabled(ruleId, enabled);
    revalidateAutomationPaths();
    return { ok: true, message: enabled ? "Rule enabled." : "Rule disabled." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveCommunicationChannelAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const channel = String(formData.get("channel") ?? "") as AdmissionCommunicationChannel;
    const enabled = String(formData.get("enabled") ?? "false") === "true";
    const phoneNumberId = String(formData.get("phoneNumberId") ?? "").trim();
    const fromEmail = String(formData.get("fromEmail") ?? "").trim();
    const config: Record<string, unknown> = {};
    if (phoneNumberId) config.phone_number_id = phoneNumberId;
    if (fromEmail) config.from_email = fromEmail;
    await upsertCommunicationChannelConfig({ channel, enabled, config });
    revalidateAutomationPaths();
    return { ok: true, message: "Channel updated." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveCommunicationChannelSecretsAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const channel = String(formData.get("channel") ?? "") as AdmissionCommunicationChannel;
    const secrets: Record<string, string> = {};
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("secret_")) continue;
      if (typeof value !== "string") continue;
      secrets[key.slice("secret_".length)] = value;
    }
    await upsertCommunicationChannelSecrets({ channel, secrets });
    revalidateAutomationPaths();
    return { ok: true, message: "Secrets saved. Values are not shown again." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function createManualCommunicationAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    await createManualJob({
      templateId: String(formData.get("templateId") ?? ""),
      channel: String(formData.get("channel") ?? "") as AdmissionCommunicationChannel,
      recipientType: String(
        formData.get("recipientType") ?? "",
      ) as AdmissionCommunicationRecipientType,
      customEmail: String(formData.get("customEmail") ?? "").trim() || null,
      leadId: String(formData.get("leadId") ?? "") || null,
      applicationId: String(formData.get("applicationId") ?? "") || null,
    });
    revalidateAutomationPaths();
    return { ok: true, message: "Message queued." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function retryCommunicationJobAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    await retryCommunicationJob(String(formData.get("jobId") ?? ""));
    revalidateAutomationPaths();
    return { ok: true, message: "Job queued for retry." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export type QueueEmailDiagnosticActionResult =
  | {
      ok: true;
      message: string;
      jobId: string;
      created: boolean;
      duplicate: boolean;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

/**
 * Queues one DIAGNOSTIC EMAIL job (SMTP_LIVE_QA → allowlisted recipient).
 * Idempotent on operationKey; never retries an existing diagnostic job.
 */
export async function queueEmailDiagnosticAction(
  formData: FormData,
): Promise<QueueEmailDiagnosticActionResult> {
  try {
    const result = await queueEmailDiagnosticJob({
      operationKey: String(formData.get("operationKey") ?? ""),
      recipientEmail: String(formData.get("recipientEmail") ?? ""),
      confirmSend: String(formData.get("confirmSend") ?? "") === "true",
    });
    revalidateAutomationPaths();
    return {
      ok: true,
      message: result.duplicate
        ? "Diagnostic job already queued for this operation key (no duplicate created)."
        : "Diagnostic email queued. The scheduled worker will send at most once.",
      jobId: result.job.id,
      created: result.created,
      duplicate: result.duplicate,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function resumeStaleImportBatchAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const batch = await resumeStaleImportBatch(String(formData.get("batchId") ?? ""));
    revalidatePath("/admissions/imports");
    revalidatePath(`/admissions/imports/${batch.id}`);
    return {
      ok: true,
      message:
        batch.status === "IMPORTING"
          ? "Stale import resumed; remaining rows continue in the background."
          : "Stale import resumed.",
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

/** Thin re-export for operations workspace server-side filters. */
export async function listCommunicationJobsAction(filters: {
  leadId?: string;
  applicationId?: string;
  status?: string;
  channel?: string;
}) {
  return listCommunicationJobs({
    leadId: filters.leadId,
    applicationId: filters.applicationId,
    status: (filters.status as "ALL") ?? "ALL",
    channel: (filters.channel as "ALL") ?? "ALL",
  });
}

export type QueueStudentRecordEmailActionResult =
  | {
      ok: true;
      message: string;
      jobId: string;
      mode: "SEND_NOW" | "SCHEDULED";
      status: string;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

/**
 * Queue an individual student-record email (Send Now or Schedule Later).
 * Recipient address is resolved server-side — never trust client email overrides.
 */
export async function queueStudentRecordEmailAction(
  formData: FormData,
): Promise<QueueStudentRecordEmailActionResult> {
  try {
    const { queueStudentRecordEmail } = await import(
      "@/server/services/admissions/communications/student-record-email"
    );
    const result = await queueStudentRecordEmail({
      leadId: String(formData.get("leadId") ?? "").trim() || null,
      applicationId: String(formData.get("applicationId") ?? "").trim() || null,
      stage: String(formData.get("stage") ?? "LEAD") as
        | "LEAD"
        | "APPLICATION"
        | "MET"
        | "INTERVIEW"
        | "OFFER"
        | "ADMISSION",
      templateId: String(formData.get("templateId") ?? ""),
      mode: String(formData.get("mode") ?? "SEND_NOW") === "SCHEDULE" ? "SCHEDULE" : "SEND_NOW",
      scheduledFor: String(formData.get("scheduledFor") ?? "").trim() || null,
      clientRequestId: String(formData.get("clientRequestId") ?? ""),
      customSubject: String(formData.get("customSubject") ?? "").trim() || null,
      customBody: String(formData.get("customBody") ?? "").trim() || null,
    });
    revalidateAutomationPaths();
    if (result.job.lead_id) revalidatePath(`/admissions/leads/${result.job.lead_id}`);
    if (result.job.application_id) {
      revalidatePath(`/admissions/applications/${result.job.application_id}`);
    }
    return {
      ok: true,
      message:
        result.mode === "SCHEDULED"
          ? "Email scheduled. It will send when due if still valid — provider acceptance is not mailbox delivery."
          : "Email queued. Provider acceptance is not mailbox delivery confirmation.",
      jobId: result.job.id,
      mode: result.mode,
      status: result.job.status,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function listStudentRecordEmailTemplatesAction(stage: string) {
  const { listStudentRecordEmailTemplates } = await import(
    "@/server/services/admissions/communications/student-record-email"
  );
  return listStudentRecordEmailTemplates({
    stage: stage as "LEAD" | "APPLICATION" | "MET" | "INTERVIEW" | "OFFER" | "ADMISSION",
  });
}

/**
 * Queue or send a freeform student email (To / CC / BCC / subject / body / files).
 * Requires write_custom. Attachments send in-request; text-only jobs use the mail worker.
 */
export async function queueManualStudentRecordEmailAction(
  formData: FormData,
): Promise<QueueStudentRecordEmailActionResult> {
  try {
    const { queueManualStudentRecordEmail } = await import(
      "@/server/services/admissions/communications/student-record-email"
    );
    const { isAllowedManualAttachment } = await import("@/lib/email/manual-composer-policy");
    const attachments: Array<{ filename: string; contentType: string; content: Buffer }> = [];
    for (const entry of formData.getAll("attachments")) {
      if (!(entry instanceof File) || entry.size <= 0) continue;
      const contentType = entry.type || "application/octet-stream";
      const allowed = isAllowedManualAttachment({
        contentType,
        sizeBytes: entry.size,
      });
      if (!allowed.ok) {
        return { ok: false, message: allowed.reason, fieldErrors: { attachments: allowed.reason } };
      }
      const buffer = Buffer.from(await entry.arrayBuffer());
      attachments.push({
        filename: entry.name || "attachment",
        contentType,
        content: buffer,
      });
    }
    const result = await queueManualStudentRecordEmail({
      leadId: String(formData.get("leadId") ?? "").trim() || null,
      applicationId: String(formData.get("applicationId") ?? "").trim() || null,
      stage: String(formData.get("stage") ?? "LEAD") as
        | "LEAD"
        | "APPLICATION"
        | "MET"
        | "INTERVIEW"
        | "OFFER"
        | "ADMISSION",
      to: String(formData.get("to") ?? ""),
      cc: String(formData.get("cc") ?? "").trim() || null,
      bcc: String(formData.get("bcc") ?? "").trim() || null,
      subject: String(formData.get("subject") ?? ""),
      bodyText: String(formData.get("bodyText") ?? ""),
      clientRequestId: String(formData.get("clientRequestId") ?? ""),
      mode: String(formData.get("mode") ?? "SEND_NOW") === "SCHEDULE" ? "SCHEDULE" : "SEND_NOW",
      scheduledFor: String(formData.get("scheduledFor") ?? "").trim() || null,
      attachments,
    });
    revalidateAutomationPaths();
    if (result.job.lead_id) revalidatePath(`/admissions/leads/${result.job.lead_id}`);
    if (result.job.application_id) {
      revalidatePath(`/admissions/applications/${result.job.application_id}`);
    }
    const message =
      result.delivery === "PROVIDER_ACCEPTED"
        ? "Email accepted by the mail provider. Provider acceptance is not mailbox delivery confirmation."
        : result.delivery === "FAILED"
          ? "Email could not be sent. Check configuration and try again."
          : result.mode === "SCHEDULED"
            ? "Email scheduled. It will send when due if still valid — provider acceptance is not mailbox delivery."
            : "Email queued. Provider acceptance is not mailbox delivery confirmation.";
    if (result.delivery === "FAILED") {
      return { ok: false, message };
    }
    return {
      ok: true,
      message,
      jobId: result.job.id,
      mode: result.mode,
      status: result.job.status,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function cancelStudentRecordEmailAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const { cancelQueuedStudentRecordEmail } = await import(
      "@/server/services/admissions/communications/student-record-email"
    );
    await cancelQueuedStudentRecordEmail(String(formData.get("jobId") ?? ""));
    revalidateAutomationPaths();
    return { ok: true, message: "Scheduled email cancelled." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}
