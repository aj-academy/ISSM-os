import "server-only";

import { previewWhatsAppBody } from "@/lib/admissions/communications/whatsapp-inbox-policy";
import { normalizeWhatsAppE164 } from "@/lib/admissions/communications/whatsapp-security";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

/**
 * Persist an outbound WhatsApp message into the inbox thread and bump
 * conversation outbound timestamps. Safe to call after a successful Graph send
 * or when a job is queued (delivery_status SENT/queued accordingly).
 */
export async function persistWhatsAppOutboundMessage(input: {
  institutionId: string;
  conversationId?: string | null;
  leadId?: string | null;
  mobileE164?: string | null;
  bodyText?: string | null;
  messageType?: string;
  mediaKind?: string | null;
  mediaId?: string | null;
  mediaMimeType?: string | null;
  mediaFilename?: string | null;
  providerMessageId?: string | null;
  outboundJobId?: string | null;
  deliveryStatus?: "SENT" | "FAILED" | "RECEIVED";
  sentByUserId?: string | null;
  service?: ServiceClient;
}): Promise<{ conversationId: string | null; messageId: string | null }> {
  const service = input.service ?? createServiceRoleClient();
  let conversationId = input.conversationId ?? null;

  if (!conversationId) {
    const mobile = normalizeWhatsAppE164(input.mobileE164);
    if (mobile) {
      const { data } = await service
        .from("admission_whatsapp_conversations")
        .select("id")
        .eq("institution_id", input.institutionId)
        .eq("mobile_e164", mobile)
        .maybeSingle();
      conversationId = (data?.id as string | undefined) ?? null;
    }
    if (!conversationId && input.leadId) {
      const { data } = await service
        .from("admission_whatsapp_conversations")
        .select("id")
        .eq("institution_id", input.institutionId)
        .eq("lead_id", input.leadId)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      conversationId = (data?.id as string | undefined) ?? null;
    }
  }

  if (!conversationId) {
    return { conversationId: null, messageId: null };
  }

  const messageType = (input.messageType ?? "TEXT").toUpperCase();
  const { data, error } = await service
    .from("admission_whatsapp_messages")
    .insert({
      institution_id: input.institutionId,
      conversation_id: conversationId,
      lead_id: input.leadId ?? null,
      direction: "OUTBOUND",
      message_type: messageType,
      body_text: input.bodyText ? String(input.bodyText).slice(0, 4096) : null,
      media_kind: input.mediaKind ?? null,
      media_id: input.mediaId ?? null,
      media_mime_type: input.mediaMimeType ?? null,
      media_filename: input.mediaFilename ?? null,
      provider_message_id: input.providerMessageId ?? null,
      outbound_job_id: input.outboundJobId ?? null,
      delivery_status: input.deliveryStatus ?? "SENT",
      sent_by_user_id: input.sentByUserId ?? null,
      provider_timestamp: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505" && input.providerMessageId) {
      const { data: existing } = await service
        .from("admission_whatsapp_messages")
        .select("id")
        .eq("institution_id", input.institutionId)
        .eq("provider_message_id", input.providerMessageId)
        .maybeSingle();
      return { conversationId, messageId: (existing?.id as string | undefined) ?? null };
    }
    logger.error("persist WhatsApp outbound message failed", { code: error.code });
    return { conversationId, messageId: null };
  }

  // Trigger updates preview/unread; ensure status stays OPEN when staff reply.
  await service
    .from("admission_whatsapp_conversations")
    .update({
      status: "OPEN",
      updated_at: new Date().toISOString(),
    })
    .eq("id", conversationId)
    .eq("institution_id", input.institutionId)
    .in("status", ["OPEN", "UNMATCHED", "AMBIGUOUS"]);

  void previewWhatsAppBody({ bodyText: input.bodyText, messageType });
  return { conversationId, messageId: (data?.id as string | undefined) ?? null };
}
