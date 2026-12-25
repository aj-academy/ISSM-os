"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import {
  ensureDefaultCommunicationChannels,
  upsertCommunicationChannelConfig,
  upsertCommunicationChannelSecrets,
} from "@/server/services/admissions/communications/channels";
import {
  cancelPendingWhatsAppJob,
  createManualJob,
  listCommunicationJobs,
  retryCommunicationJob,
} from "@/server/services/admissions/communications/jobs";
import { queueEmailDiagnosticJob } from "@/server/services/admissions/communications/email-diagnostics";
import { queueWhatsAppDiagnosticJob } from "@/server/services/admissions/communications/whatsapp-diagnostics";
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
  duplicateCommunicationTemplate,
  setCommunicationTemplateActive,
  updateCommunicationTemplate,
} from "@/server/services/admissions/communications/templates";
import { ensureDefaultWhatsAppTemplates } from "@/server/services/admissions/communications/default-whatsapp-templates";
import { syncWhatsAppTemplateMetaStatuses } from "@/server/services/admissions/communications/whatsapp-template-meta-sync";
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
  revalidatePath(`${BASE}/whatsapp-journeys`);
  revalidatePath(`${BASE}/whatsapp-ops`);
  revalidatePath("/admissions/communications/email-campaigns");
  revalidatePath("/admissions/communications/email-automation");
  revalidatePath("/admissions/communications/whatsapp-campaigns");
  revalidatePath("/admissions/communications/whatsapp-automation");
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
    // Templates first (rules depend on them); reminder + event rules in parallel.
    const result = await ensureDefaultAdmissionsTemplates(institutionId);
    const [rules, automation] = await Promise.all([
      ensureDefaultAdmissionsReminderRules(institutionId),
      ensureDefaultAdmissionsAutomationRules(institutionId),
    ]);
    revalidatePath(`${BASE}/templates`);
    revalidatePath(`${BASE}/rules`);
    revalidatePath(BASE);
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
    const productCategory = String(formData.get("productCategory") ?? "").trim() || null;
    const metaCategory = String(formData.get("metaCategory") ?? "").trim() || null;
    const metaStatus = String(formData.get("metaStatus") ?? "").trim() || null;
    const usageNotes = String(formData.get("usageNotes") ?? "");
    const audienceNotes = String(formData.get("audienceNotes") ?? "");
    const primaryLanguage = String(formData.get("primaryLanguage") ?? "en");
    const variableMapRaw = String(formData.get("variableMap") ?? "").trim();
    let variableMap: Record<string, string> | undefined;
    if (variableMapRaw) {
      try {
        const parsed = JSON.parse(variableMapRaw) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return { ok: false, message: "Variable map must be a JSON object." };
        }
        variableMap = {};
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof value === "string" && value.trim()) variableMap[key] = value.trim();
        }
      } catch {
        return { ok: false, message: "Variable map must be valid JSON." };
      }
    }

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
        productCategory,
        metaCategory,
        metaStatus,
        usageNotes,
        audienceNotes,
        primaryLanguage,
        variableMap,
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
        productCategory,
        metaCategory,
        metaStatus: metaStatus ?? "DRAFT",
        usageNotes,
        audienceNotes,
        primaryLanguage,
        variableMap,
      });
    }
    revalidatePath(`${BASE}/templates`);
    revalidatePath(BASE);
    return { ok: true, message: "Template saved." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function setCommunicationTemplateActiveAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const templateId = String(formData.get("templateId") ?? "").trim();
    const active = String(formData.get("active") ?? "false") === "true";
    if (!templateId) {
      return { ok: false, message: "Template is required." };
    }
    await setCommunicationTemplateActive({ templateId, active });
    revalidatePath(`${BASE}/templates`);
    revalidatePath(BASE);
    return {
      ok: true,
      message: active ? "Template enabled." : "Template disabled.",
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function installDefaultWhatsAppTemplatesAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const institutionId = String(formData.get("institutionId") ?? "");
    const result = await ensureDefaultWhatsAppTemplates(institutionId);
    revalidatePath(`${BASE}/templates`);
    revalidatePath(BASE);
    const createdMessage =
      result.created.length > 0
        ? `Prepared ${result.created.length} WhatsApp template(s).`
        : "No new WhatsApp templates were needed.";
    const existingMessage = `${result.existing.length} existing WhatsApp template code(s) preserved.`;
    const skippedMessage =
      result.skippedInvalid.length > 0
        ? ` ${result.skippedInvalid.length} skipped due to invalid variables.`
        : "";
    return {
      ok: true,
      message: `${createdMessage} ${existingMessage}${skippedMessage} Templates stay Draft/inactive until Meta approval. Live send remains off.`,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function duplicateCommunicationTemplateAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const templateId = String(formData.get("templateId") ?? "").trim();
    if (!templateId) return { ok: false, message: "Template is required." };
    await duplicateCommunicationTemplate(templateId);
    revalidatePath(`${BASE}/templates`);
    revalidatePath(BASE);
    return { ok: true, message: "Template duplicated as a Draft copy." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function syncWhatsAppTemplateMetaStatusesAction(): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const result = await syncWhatsAppTemplateMetaStatuses();
    revalidatePath(`${BASE}/templates`);
    revalidatePath(BASE);
    return { ok: true, message: result.message };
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
    const wabaId = String(formData.get("wabaId") ?? "").trim();
    const graphApiVersion = String(formData.get("graphApiVersion") ?? "").trim();
    const liveEnabled = String(formData.get("liveEnabled") ?? "false") === "true";
    const fromEmail = String(formData.get("fromEmail") ?? "").trim();
    const config: Record<string, unknown> = {};
    if (channel === "WHATSAPP") {
      config.phone_number_id = phoneNumberId;
      config.waba_id = wabaId;
      if (graphApiVersion) config.graph_api_version = graphApiVersion;
      config.live_enabled = liveEnabled;
    }
    if (fromEmail) config.from_email = fromEmail;
    await upsertCommunicationChannelConfig({ channel, enabled, config });
    revalidateAutomationPaths();
    return { ok: true, message: "Channel updated." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveWhatsAppConsentAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const { upsertWhatsAppConsent } = await import(
      "@/server/services/admissions/communications/whatsapp-consent"
    );
    await upsertWhatsAppConsent({
      leadId: String(formData.get("leadId") ?? ""),
      status: String(formData.get("status") ?? ""),
      source: String(formData.get("source") ?? "STAFF"),
      evidence: String(formData.get("evidence") ?? "").trim() || null,
    });
    revalidatePath("/admissions/leads");
    revalidateAutomationPaths();
    return { ok: true, message: "WhatsApp consent updated." };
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
): Promise<AdmissionsCommunicationsActionResult & { jobId?: string }> {
  try {
    const job = await createManualJob({
      templateId: String(formData.get("templateId") ?? ""),
      channel: String(formData.get("channel") ?? "") as AdmissionCommunicationChannel,
      recipientType: String(
        formData.get("recipientType") ?? "",
      ) as AdmissionCommunicationRecipientType,
      customEmail: String(formData.get("customEmail") ?? "").trim() || null,
      leadId: String(formData.get("leadId") ?? "") || null,
      applicationId: String(formData.get("applicationId") ?? "") || null,
      operationKey: String(formData.get("operationKey") ?? "").trim() || null,
    });
    revalidateAutomationPaths();
    revalidatePath("/admissions/leads");
    return { ok: true, message: "Message queued.", jobId: job.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function cancelPendingWhatsAppJobAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    await cancelPendingWhatsAppJob(String(formData.get("jobId") ?? ""));
    revalidateAutomationPaths();
    revalidatePath("/admissions/leads");
    return { ok: true, message: "WhatsApp job cancelled." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function retryCommunicationJobAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const jobId = String(formData.get("jobId") ?? "");
    const { createServiceRoleClient } = await import("@/server/db/service-role-client");
    const { requireAdmissionsLeadOpsManager } = await import("@/server/authz/admissions");
    const ctx = await requireAdmissionsLeadOpsManager();
    const service = createServiceRoleClient();
    const { data: existing } = await service
      .from("admission_communication_jobs")
      .select("channel")
      .eq("id", jobId)
      .eq("institution_id", ctx.session.user.institution_id)
      .maybeSingle();
    if (existing?.channel === "WHATSAPP") {
      const { retryWhatsAppJobWithOpsGates } = await import(
        "@/server/services/admissions/communications/whatsapp-ops"
      );
      await retryWhatsAppJobWithOpsGates(jobId);
    } else {
      await retryCommunicationJob(jobId);
    }
    revalidateAutomationPaths();
    revalidatePath("/admissions/automation/whatsapp-ops");
    revalidatePath("/admissions/communications/whatsapp-automation");
    revalidatePath("/admissions/communications/whatsapp-campaigns");
    return { ok: true, message: "Job queued for retry." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function acknowledgeWhatsAppOpsAlertAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const { acknowledgeWhatsAppOpsAlert } = await import(
      "@/server/services/admissions/communications/whatsapp-ops"
    );
    await acknowledgeWhatsAppOpsAlert(String(formData.get("alertKey") ?? ""));
    revalidatePath("/admissions/automation/whatsapp-ops");
    revalidatePath("/admissions/communications/whatsapp-automation");
    return { ok: true, message: "Alert acknowledged." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function replayWhatsAppWebhookEventAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const { replayWhatsAppWebhookEvent } = await import(
      "@/server/services/admissions/communications/whatsapp-ops"
    );
    const result = await replayWhatsAppWebhookEvent(String(formData.get("eventId") ?? ""));
    revalidatePath("/admissions/automation/whatsapp-ops");
    revalidatePath("/admissions/communications/whatsapp-automation");
    return { ok: true, message: result.message };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function disableWhatsAppLiveKillSwitchAction(): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const { setWhatsAppLiveKillSwitch } = await import(
      "@/server/services/admissions/communications/whatsapp-ops"
    );
    await setWhatsAppLiveKillSwitch(false);
    revalidateAutomationPaths();
    revalidatePath("/admissions/automation/whatsapp-ops");
    revalidatePath("/admissions/automation/channels");
    revalidatePath("/admissions/communications/whatsapp-automation");
    revalidatePath("/admissions/communications/whatsapp-campaigns");
    return { ok: true, message: "WhatsApp live kill switch confirmed OFF. Pending sends remain blocked." };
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

export type QueueWhatsAppDiagnosticActionResult =
  | {
      ok: true;
      message: string;
      jobId: string;
      created: boolean;
      duplicate: boolean;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

/**
 * Queues one DIAGNOSTIC WhatsApp job to an allowlisted staff handset.
 * Idempotent on operationKey; never retries an existing diagnostic job.
 */
export async function queueWhatsAppDiagnosticAction(
  formData: FormData,
): Promise<QueueWhatsAppDiagnosticActionResult> {
  try {
    const result = await queueWhatsAppDiagnosticJob({
      operationKey: String(formData.get("operationKey") ?? ""),
      recipientMobile: String(formData.get("recipientMobile") ?? ""),
      confirmSend: String(formData.get("confirmSend") ?? "") === "true",
      confirmTestConsent: String(formData.get("confirmTestConsent") ?? "") === "true",
    });
    revalidateAutomationPaths();
    return {
      ok: true,
      message: result.duplicate
        ? "WhatsApp diagnostic already queued for this operation key (no duplicate created)."
        : "WhatsApp diagnostic queued. The worker will send only if channel + live switches remain on.",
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

export async function ensureWhatsAppJourneysAction(): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const { ensureWhatsAppJourneyCatalogInstalled } = await import(
      "@/server/services/admissions/communications/whatsapp-journeys"
    );
    const result = await ensureWhatsAppJourneyCatalogInstalled();
    revalidateAutomationPaths();
    return {
      ok: true,
      message:
        result.installed > 0
          ? `Installed ${result.installed} WhatsApp journey config(s). All remain disabled until enabled.`
          : "WhatsApp journey catalog is already installed. Journeys remain disabled until enabled.",
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function saveWhatsAppJourneyAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult> {
  try {
    const { updateWhatsAppJourneyConfig } = await import(
      "@/server/services/admissions/communications/whatsapp-journeys"
    );
    await updateWhatsAppJourneyConfig({
      journeyKey: String(formData.get("journeyKey") ?? ""),
      enabled: String(formData.get("enabled") ?? "false") === "true",
      templateId: String(formData.get("templateId") ?? "").trim() || null,
      delaySeconds: Number(formData.get("delaySeconds") ?? 0),
      maxFollowUps: Number(formData.get("maxFollowUps") ?? 1),
      officeHoursOnly: formData.get("officeHoursOnly") === "true",
      officeHoursStart: Number(formData.get("officeHoursStart") ?? 9),
      officeHoursEnd: Number(formData.get("officeHoursEnd") ?? 18),
    });
    revalidateAutomationPaths();
    return { ok: true, message: "WhatsApp journey saved." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function previewWhatsAppJourneyAction(
  formData: FormData,
): Promise<AdmissionsCommunicationsActionResult & { preview?: Record<string, unknown> }> {
  try {
    const { previewWhatsAppJourney } = await import(
      "@/server/services/admissions/communications/whatsapp-journeys"
    );
    const preview = await previewWhatsAppJourney(String(formData.get("journeyKey") ?? ""));
    return {
      ok: true,
      message: preview.enabled
        ? "Preview: journey is ENABLED (still subject to live kill switch + consent at send)."
        : "Preview: journey is DISABLED — no jobs will be enqueued from this journey.",
      preview,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}
