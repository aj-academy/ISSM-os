import "server-only";

import { logger } from "@/lib/logger/logger";
import { safeCommunicationErrorMessage } from "@/lib/admissions/communications/policy";
import {
  computeServiceWindowExpiresAt,
  conversationStatusForMatch,
  extractWhatsAppWebhookEntities,
  isMeaningfulInboundReply,
  isWhatsAppOptOutText,
  resolveWhatsAppLeadMatch,
  sha256Hex,
  shouldApplyWhatsAppDeliveryStatus,
  whatsappWebhookEventKey,
  type ExtractedWhatsAppInboundMessage,
} from "@/lib/admissions/communications/whatsapp-inbound-policy";
import { normalizeWhatsAppE164 } from "@/lib/admissions/communications/whatsapp-security";
import { writeAuditLog } from "@/server/audit/write-audit";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { updateJobDeliveryStatus } from "@/server/services/admissions/communications/jobs";
import { recordKeywordWhatsAppOptOut } from "@/server/services/admissions/communications/whatsapp-consent";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

async function findLeadsByMobile(
  service: ServiceClient,
  institutionId: string,
  mobileE164: string,
): Promise<Array<{ id: string; assigned_to_user_id: string | null; mobile: string | null }>> {
  const { data, error } = await service
    .from("admission_leads")
    .select("id, assigned_to_user_id, mobile")
    .eq("institution_id", institutionId)
    .not("mobile", "is", null);
  if (error) {
    logger.error("WhatsApp lead match query failed", { code: error.code });
    throw new Error(`WHATSAPP_LEAD_MATCH_FAILED:${error.code ?? "UNKNOWN"}`);
  }
  const target = digitsOnly(mobileE164);
  return (data ?? []).filter((row) => {
    const normalized = normalizeWhatsAppE164(row.mobile) ?? digitsOnly(String(row.mobile ?? ""));
    return normalized === target;
  }) as Array<{ id: string; assigned_to_user_id: string | null; mobile: string | null }>;
}

async function upsertConversation(input: {
  service: ServiceClient;
  institutionId: string;
  mobileE164: string;
  waId: string | null;
  leadId: string | null;
  status: string;
  assignedCounsellorUserId: string | null;
  matchReason: string;
  inboundAt: string;
}) {
  const windowExpires = computeServiceWindowExpiresAt(input.inboundAt).toISOString();
  const { data: existing } = await input.service
    .from("admission_whatsapp_conversations")
    .select("id, lead_id, status")
    .eq("institution_id", input.institutionId)
    .eq("mobile_e164", input.mobileE164)
    .maybeSingle();

  if (existing?.id) {
    const { data, error } = await input.service
      .from("admission_whatsapp_conversations")
      .update({
        wa_id: input.waId,
        lead_id: input.leadId ?? existing.lead_id,
        status: input.status,
        assigned_counsellor_user_id: input.assignedCounsellorUserId,
        match_reason: input.matchReason,
        last_inbound_at: input.inboundAt,
        service_window_expires_at: windowExpires,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .eq("institution_id", input.institutionId)
      .select("id")
      .single();
    if (error || !data) {
      throw new Error(`WHATSAPP_CONVERSATION_UPDATE_FAILED:${error?.code ?? "missing"}`);
    }
    return data.id as string;
  }

  const { data, error } = await input.service
    .from("admission_whatsapp_conversations")
    .insert({
      institution_id: input.institutionId,
      lead_id: input.leadId,
      wa_id: input.waId,
      mobile_e164: input.mobileE164,
      status: input.status,
      assigned_counsellor_user_id: input.assignedCounsellorUserId,
      match_reason: input.matchReason,
      last_inbound_at: input.inboundAt,
      service_window_expires_at: windowExpires,
    })
    .select("id")
    .single();
  if (error || !data) {
    // Race: unique mobile — re-read
    if (error?.code === "23505") {
      const { data: raced } = await input.service
        .from("admission_whatsapp_conversations")
        .select("id")
        .eq("institution_id", input.institutionId)
        .eq("mobile_e164", input.mobileE164)
        .maybeSingle();
      if (raced?.id) return raced.id as string;
    }
    throw new Error(`WHATSAPP_CONVERSATION_INSERT_FAILED:${error?.code ?? "missing"}`);
  }
  return data.id as string;
}

async function insertInboundMessage(input: {
  service: ServiceClient;
  institutionId: string;
  conversationId: string;
  leadId: string | null;
  message: ExtractedWhatsAppInboundMessage;
  inboundAt: string;
}): Promise<"created" | "duplicate"> {
  const { error } = await input.service.from("admission_whatsapp_messages").insert({
    institution_id: input.institutionId,
    conversation_id: input.conversationId,
    lead_id: input.leadId,
    direction: "INBOUND",
    message_type: input.message.messageType,
    body_text: input.message.bodyText,
    media_kind:
      input.message.messageType === "IMAGE" ||
      input.message.messageType === "DOCUMENT" ||
      input.message.messageType === "AUDIO" ||
      input.message.messageType === "VIDEO"
        ? input.message.messageType.toLowerCase()
        : null,
    media_id: input.message.mediaId,
    media_mime_type: input.message.mediaMimeType,
    media_sha256: input.message.mediaSha256,
    media_filename: input.message.mediaFilename,
    provider_message_id: input.message.providerMessageId,
    delivery_status: "RECEIVED",
    provider_timestamp: input.inboundAt,
    raw_type: input.message.rawType,
  });
  if (error) {
    if (error.code === "23505") return "duplicate";
    throw new Error(`WHATSAPP_MESSAGE_INSERT_FAILED:${error.code ?? "UNKNOWN"}`);
  }
  return "created";
}

async function cancelNoResponseFollowUps(input: {
  service: ServiceClient;
  institutionId: string;
  leadId: string;
}): Promise<number> {
  const { data, error } = await input.service.rpc("admissions_cancel_whatsapp_no_response_jobs", {
    p_institution_id: input.institutionId,
    p_lead_id: input.leadId,
    p_reason: "INBOUND_REPLY",
  });
  if (error) {
    logger.error("cancel no-response WhatsApp jobs failed", { code: error.code });
    return 0;
  }
  const legacy = typeof data === "number" ? data : Number(data ?? 0);
  // Also cancel journey-tagged follow-ups / escalations marked cancel-on-inbound-reply.
  const { cancelWhatsAppJourneyJobsForLead } = await import(
    "@/server/services/admissions/communications/whatsapp-journeys"
  );
  const journeyCancelled = await cancelWhatsAppJourneyJobsForLead({
    institutionId: input.institutionId,
    leadId: input.leadId,
    reason: "INBOUND_REPLY",
    replySensitiveOnly: true,
  });
  return legacy + journeyCancelled;
}

async function recordInboundCrmEvent(input: {
  service: ServiceClient;
  institutionId: string;
  leadId: string;
  eventType: "WHATSAPP_INBOUND_RECEIVED" | "WHATSAPP_OPT_OUT";
  remarks: string;
  performedBy: string | null;
}) {
  const { error } = await input.service.from("admission_lead_crm_events").insert({
    institution_id: input.institutionId,
    lead_id: input.leadId,
    event_type: input.eventType,
    remarks: input.remarks.slice(0, 500),
    performed_by: input.performedBy,
  });
  if (error) {
    logger.error("WhatsApp inbound CRM event failed", { code: error.code });
  }
}

async function applyStatusEvent(input: {
  service: ServiceClient;
  institutionId: string;
  providerMessageId: string;
  status: string;
  error: string | null;
}) {
  const mapped =
    input.status === "delivered"
      ? "DELIVERED"
      : input.status === "read"
        ? "READ"
        : input.status === "failed"
          ? "FAILED"
          : input.status === "sent"
            ? "SENT"
            : null;
  if (!mapped) return;

  const { data: message } = await input.service
    .from("admission_whatsapp_messages")
    .select("id, delivery_status, outbound_job_id")
    .eq("institution_id", input.institutionId)
    .eq("provider_message_id", input.providerMessageId)
    .maybeSingle();

  if (message?.id) {
    if (
      shouldApplyWhatsAppDeliveryStatus({
        current: message.delivery_status,
        next: mapped === "SENT" ? "SENT" : mapped,
      })
    ) {
      await input.service
        .from("admission_whatsapp_messages")
        .update({ delivery_status: mapped })
        .eq("id", message.id)
        .eq("institution_id", input.institutionId);
    }
  }

  if (mapped === "DELIVERED" || mapped === "READ" || mapped === "FAILED") {
    const { data: job } = await input.service
      .from("admission_communication_jobs")
      .select("id, status")
      .eq("institution_id", input.institutionId)
      .eq("provider_message_id", input.providerMessageId)
      .maybeSingle();
    if (
      job &&
      shouldApplyWhatsAppDeliveryStatus({
        current: job.status,
        next: mapped,
      })
    ) {
      await updateJobDeliveryStatus({
        institutionId: input.institutionId,
        providerMessageId: input.providerMessageId,
        status: mapped,
        errorCategory: mapped === "FAILED" ? "PROVIDER_ERROR" : null,
        errorMessage:
          mapped === "FAILED"
            ? safeCommunicationErrorMessage(input.error ?? "WhatsApp delivery failed")
            : null,
      });
    }
  }
}

async function processInboundMessage(input: {
  service: ServiceClient;
  institutionId: string;
  message: ExtractedWhatsAppInboundMessage;
}): Promise<"created" | "duplicate" | "skipped"> {
  const mobileE164 = input.message.mobileE164;
  if (!mobileE164) return "skipped";

  const inboundAt = input.message.timestamp ?? new Date().toISOString();
  const leads = await findLeadsByMobile(input.service, input.institutionId, mobileE164);
  const match = resolveWhatsAppLeadMatch(leads);
  const optedOut = isWhatsAppOptOutText(input.message.bodyText);
  const status = conversationStatusForMatch(match, optedOut);
  const leadId = match.kind === "MATCHED" ? match.leadId : null;
  const assigned =
    match.kind === "MATCHED" ? match.assignedCounsellorUserId : null;
  const matchReason =
    match.kind === "MATCHED"
      ? "EXACT_MOBILE"
      : match.kind === "AMBIGUOUS"
        ? "AMBIGUOUS_MOBILE"
        : "NO_LEAD";

  const conversationId = await upsertConversation({
    service: input.service,
    institutionId: input.institutionId,
    mobileE164,
    waId: input.message.waId || null,
    leadId,
    status,
    assignedCounsellorUserId: assigned,
    matchReason,
    inboundAt,
  });

  const inserted = await insertInboundMessage({
    service: input.service,
    institutionId: input.institutionId,
    conversationId,
    leadId,
    message: input.message,
    inboundAt,
  });
  if (inserted === "duplicate") return "duplicate";

  if (leadId && optedOut) {
    await recordKeywordWhatsAppOptOut({
      institutionId: input.institutionId,
      leadId,
      evidence: `keyword:${(input.message.bodyText ?? "STOP").slice(0, 40)}`,
    });
    await recordInboundCrmEvent({
      service: input.service,
      institutionId: input.institutionId,
      leadId,
      eventType: "WHATSAPP_OPT_OUT",
      remarks: "Inbound WhatsApp opt-out keyword received.",
      performedBy: assigned,
    });
    await writeAuditLog({
      institutionId: input.institutionId,
      actorUserId: null,
      actorRole: null,
      action: "WHATSAPP_INBOUND_OPT_OUT",
      entityType: "ADMISSION_LEAD",
      entityId: leadId,
      after: {
        conversation_id: conversationId,
        provider_message_id: input.message.providerMessageId,
      },
    });
    return "created";
  }

  if (
    leadId &&
    isMeaningfulInboundReply({
      messageType: input.message.messageType,
      bodyText: input.message.bodyText,
    })
  ) {
    const cancelled = await cancelNoResponseFollowUps({
      service: input.service,
      institutionId: input.institutionId,
      leadId,
    });
    await recordInboundCrmEvent({
      service: input.service,
      institutionId: input.institutionId,
      leadId,
      eventType: "WHATSAPP_INBOUND_RECEIVED",
      remarks: `Inbound WhatsApp ${input.message.messageType.toLowerCase()} received.`,
      performedBy: assigned,
    });
    await writeAuditLog({
      institutionId: input.institutionId,
      actorUserId: null,
      actorRole: null,
      action: "WHATSAPP_INBOUND_RECEIVED",
      entityType: "ADMISSION_WHATSAPP_CONVERSATION",
      entityId: conversationId,
      after: {
        lead_id: leadId,
        cancelled_no_response_jobs: cancelled,
        provider_message_id: input.message.providerMessageId,
        assigned_counsellor_user_id: assigned,
      },
    });
  } else if (!leadId) {
    await writeAuditLog({
      institutionId: input.institutionId,
      actorUserId: null,
      actorRole: null,
      action:
        match.kind === "AMBIGUOUS"
          ? "WHATSAPP_INBOUND_AMBIGUOUS"
          : "WHATSAPP_INBOUND_UNMATCHED",
      entityType: "ADMISSION_WHATSAPP_CONVERSATION",
      entityId: conversationId,
      after: {
        mobile_redacted: `***${mobileE164.slice(-4)}`,
        match_reason: matchReason,
        provider_message_id: input.message.providerMessageId,
      },
    });
  }

  return "created";
}

/**
 * Process a verified Meta WhatsApp webhook payload for one institution.
 * Idempotent on payload hash and provider message ids. Never creates student records.
 */
export async function processWhatsAppInboundWebhook(input: {
  institutionId: string;
  phoneNumberIdExpected: string;
  rawBody: string;
  payload: unknown;
}): Promise<{
  ok: true;
  duplicateWebhook: boolean;
  inboundProcessed: number;
  inboundDuplicates: number;
  statusesProcessed: number;
}> {
  const service = createServiceRoleClient();
  const payloadSha = sha256Hex(input.rawBody);
  const eventKey = whatsappWebhookEventKey(input.institutionId, payloadSha);
  const extracted = extractWhatsAppWebhookEntities(input.payload);

  const { data: existingEvent } = await service
    .from("admission_whatsapp_webhook_events")
    .select("id, process_status")
    .eq("institution_id", input.institutionId)
    .eq("event_key", eventKey)
    .maybeSingle();

  if (existingEvent?.process_status === "PROCESSED") {
    return {
      ok: true,
      duplicateWebhook: true,
      inboundProcessed: 0,
      inboundDuplicates: 0,
      statusesProcessed: 0,
    };
  }

  if (!existingEvent) {
    const { error: insertError } = await service.from("admission_whatsapp_webhook_events").insert({
      institution_id: input.institutionId,
      event_key: eventKey,
      phone_number_id: input.phoneNumberIdExpected || null,
      payload_sha256: payloadSha,
      process_status: "PENDING",
      inbound_count: extracted.inbound.length,
      status_count: extracted.statuses.length,
    });
    if (insertError && insertError.code !== "23505") {
      throw new Error(`WHATSAPP_WEBHOOK_LEDGER_FAILED:${insertError.code ?? "UNKNOWN"}`);
    }
  }
  // Best-effort redacted envelope for W6 verified-event replay (no-op pre-migration).
  try {
    const { persistWhatsAppWebhookSanitizedEnvelope } = await import(
      "@/server/services/admissions/communications/whatsapp-ops"
    );
    await persistWhatsAppWebhookSanitizedEnvelope({
      institutionId: input.institutionId,
      eventKey,
      payload: input.payload,
    });
  } catch {
    // ignore — ops persistence is optional until migration applied
  }

  let inboundProcessed = 0;
  let inboundDuplicates = 0;
  let statusesProcessed = 0;

  try {
    for (const status of extracted.statuses) {
      if (!input.phoneNumberIdExpected || status.phoneNumberId !== input.phoneNumberIdExpected) {
        continue;
      }
      await applyStatusEvent({
        service,
        institutionId: input.institutionId,
        providerMessageId: status.providerMessageId,
        status: status.status,
        error: status.error,
      });
      statusesProcessed += 1;
    }

    for (const message of extracted.inbound) {
      if (!input.phoneNumberIdExpected || message.phoneNumberId !== input.phoneNumberIdExpected) {
        continue;
      }
      const result = await processInboundMessage({
        service,
        institutionId: input.institutionId,
        message,
      });
      if (result === "created") inboundProcessed += 1;
      if (result === "duplicate") inboundDuplicates += 1;
    }

    await service
      .from("admission_whatsapp_webhook_events")
      .update({
        process_status: "PROCESSED",
        processed_at: new Date().toISOString(),
        inbound_count: extracted.inbound.length,
        status_count: extracted.statuses.length,
        error_summary: null,
      })
      .eq("institution_id", input.institutionId)
      .eq("event_key", eventKey);

    return {
      ok: true,
      duplicateWebhook: false,
      inboundProcessed,
      inboundDuplicates,
      statusesProcessed,
    };
  } catch (error) {
    const summary = String(error instanceof Error ? error.message : "processing_failed").slice(
      0,
      500,
    );
    await service
      .from("admission_whatsapp_webhook_events")
      .update({
        process_status: "FAILED",
        error_summary: summary,
      })
      .eq("institution_id", input.institutionId)
      .eq("event_key", eventKey);
    throw error;
  }
}

/** Load CS window for session sends — metadata only. */
export async function loadWhatsAppCustomerServiceWindow(input: {
  institutionId: string;
  leadId?: string | null;
  mobileE164?: string | null;
}): Promise<{ expiresAt: string | null; lastInboundAt: string | null }> {
  const service = createServiceRoleClient();
  let query = service
    .from("admission_whatsapp_conversations")
    .select("service_window_expires_at, last_inbound_at")
    .eq("institution_id", input.institutionId)
    .limit(1);
  if (input.leadId) query = query.eq("lead_id", input.leadId);
  else if (input.mobileE164) query = query.eq("mobile_e164", input.mobileE164);
  else return { expiresAt: null, lastInboundAt: null };
  const { data } = await query.maybeSingle();
  return {
    expiresAt: (data?.service_window_expires_at as string | null) ?? null,
    lastInboundAt: (data?.last_inbound_at as string | null) ?? null,
  };
}
