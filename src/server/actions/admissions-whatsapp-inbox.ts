"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { requireAdmissionsLeadsWriter } from "@/server/authz/admissions";
import { createManualJob } from "@/server/services/admissions/communications/jobs";
import {
  assignWhatsAppConversation,
  linkWhatsAppConversationLead,
  markWhatsAppConversationRead,
  queueWhatsAppSessionMediaReply,
  queueWhatsAppSessionReply,
  setWhatsAppConversationStatus,
} from "@/server/services/admissions/communications/whatsapp-inbox";
import type { AdmissionCommunicationChannel, AdmissionCommunicationRecipientType } from "@/types/admissions";
import type { WhatsAppSessionMediaType } from "@/lib/admissions/communications/whatsapp-security";

export type WhatsAppInboxActionResult = {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
  jobId?: string;
};

function revalidateInbox(conversationId?: string | null) {
  revalidatePath("/admissions/whatsapp");
  revalidatePath("/admissions/communications/whatsapp-campaigns");
  if (conversationId) {
    revalidatePath(`/admissions/whatsapp?c=${conversationId}`);
  }
  revalidatePath("/admissions/leads");
}

export async function markWhatsAppConversationReadAction(
  formData: FormData,
): Promise<WhatsAppInboxActionResult> {
  try {
    const conversationId = String(formData.get("conversationId") ?? "");
    await markWhatsAppConversationRead(conversationId);
    revalidateInbox(conversationId);
    return { ok: true, message: "Marked as read." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function assignWhatsAppConversationAction(
  formData: FormData,
): Promise<WhatsAppInboxActionResult> {
  try {
    const conversationId = String(formData.get("conversationId") ?? "");
    const counsellorUserId = String(formData.get("counsellorUserId") ?? "").trim() || null;
    const notes = String(formData.get("notes") ?? "").trim() || null;
    await assignWhatsAppConversation({ conversationId, counsellorUserId, notes });
    revalidateInbox(conversationId);
    return { ok: true, message: counsellorUserId ? "Conversation assigned." : "Conversation unassigned." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function setWhatsAppConversationStatusAction(
  formData: FormData,
): Promise<WhatsAppInboxActionResult> {
  try {
    const conversationId = String(formData.get("conversationId") ?? "");
    const status = String(formData.get("status") ?? "") as "OPEN" | "CLOSED";
    await setWhatsAppConversationStatus({ conversationId, status });
    revalidateInbox(conversationId);
    return { ok: true, message: `Conversation marked ${status.toLowerCase()}.` };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function linkWhatsAppConversationLeadAction(
  formData: FormData,
): Promise<WhatsAppInboxActionResult> {
  try {
    const conversationId = String(formData.get("conversationId") ?? "");
    const leadId = String(formData.get("leadId") ?? "");
    const notes = String(formData.get("notes") ?? "").trim() || null;
    await linkWhatsAppConversationLead({ conversationId, leadId, notes });
    revalidateInbox(conversationId);
    return { ok: true, message: "Lead linked to conversation." };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function queueWhatsAppSessionReplyAction(
  formData: FormData,
): Promise<WhatsAppInboxActionResult> {
  try {
    const conversationId = String(formData.get("conversationId") ?? "");
    const job = await queueWhatsAppSessionReply({
      conversationId,
      body: String(formData.get("body") ?? ""),
      operationKey: String(formData.get("operationKey") ?? ""),
    });
    revalidateInbox(conversationId);
    return { ok: true, message: "Reply queued.", jobId: job.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function queueWhatsAppSessionMediaReplyAction(
  formData: FormData,
): Promise<WhatsAppInboxActionResult> {
  try {
    const conversationId = String(formData.get("conversationId") ?? "");
    const job = await queueWhatsAppSessionMediaReply({
      conversationId,
      mediaLink: String(formData.get("mediaLink") ?? ""),
      mediaType: String(formData.get("mediaType") ?? "document") as WhatsAppSessionMediaType,
      filename: String(formData.get("filename") ?? "").trim() || null,
      operationKey: String(formData.get("operationKey") ?? ""),
    });
    revalidateInbox(conversationId);
    return { ok: true, message: "Media reply queued.", jobId: job.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function queueWhatsAppInboxTemplateAction(
  formData: FormData,
): Promise<WhatsAppInboxActionResult> {
  try {
    const ctx = await requireAdmissionsLeadsWriter();
    const conversationId = String(formData.get("conversationId") ?? "").trim() || null;
    const job = await createManualJob({
      templateId: String(formData.get("templateId") ?? ""),
      channel: "WHATSAPP" as AdmissionCommunicationChannel,
      recipientType: "LEAD" as AdmissionCommunicationRecipientType,
      leadId: String(formData.get("leadId") ?? "") || null,
      operationKey: String(formData.get("operationKey") ?? "").trim() || null,
      whatsappConversationId: conversationId,
      authorized: ctx,
    });
    revalidateInbox(conversationId);
    return { ok: true, message: "Template message queued.", jobId: job.id };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}
