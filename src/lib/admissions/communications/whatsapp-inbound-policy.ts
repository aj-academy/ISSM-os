/**
 * Pure WhatsApp inbound webhook policy (no I/O).
 */

import { createHash } from "node:crypto";
import {
  WHATSAPP_CUSTOMER_SERVICE_WINDOW_MS,
  normalizeWhatsAppE164,
} from "@/lib/admissions/communications/whatsapp-security";

export const WHATSAPP_OPT_OUT_KEYWORDS = [
  "STOP",
  "UNSUBSCRIBE",
  "CANCEL",
  "END",
  "QUIT",
  "OPTOUT",
  "OPT-OUT",
  "OPT OUT",
] as const;

export const WHATSAPP_INBOUND_MESSAGE_TYPES = [
  "TEXT",
  "IMAGE",
  "DOCUMENT",
  "AUDIO",
  "VIDEO",
  "BUTTON",
  "LIST",
  "UNKNOWN",
] as const;
export type WhatsAppInboundMessageType = (typeof WHATSAPP_INBOUND_MESSAGE_TYPES)[number];

export type WhatsAppConversationStatus =
  | "OPEN"
  | "UNMATCHED"
  | "AMBIGUOUS"
  | "CLOSED"
  | "OPTED_OUT";

export type WhatsAppDeliveryStatusRank = "SENT" | "DELIVERED" | "READ" | "FAILED";

export type ExtractedWhatsAppInboundMessage = {
  providerMessageId: string;
  waId: string;
  mobileE164: string | null;
  phoneNumberId: string;
  timestamp: string | null;
  messageType: WhatsAppInboundMessageType;
  rawType: string;
  bodyText: string | null;
  buttonReplyId: string | null;
  listReplyId: string | null;
  mediaId: string | null;
  mediaMimeType: string | null;
  mediaSha256: string | null;
  mediaFilename: string | null;
};

export type ExtractedWhatsAppStatusEvent = {
  providerMessageId: string;
  status: string;
  phoneNumberId: string;
  timestamp: string | null;
  error: string | null;
};

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function whatsappWebhookEventKey(institutionId: string, payloadSha256: string): string {
  return sha256Hex(`${institutionId}:${payloadSha256}`).slice(0, 64);
}

export function isWhatsAppOptOutText(body: string | null | undefined): boolean {
  const normalized = String(body ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^\w\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return false;
  if ((WHATSAPP_OPT_OUT_KEYWORDS as readonly string[]).includes(normalized)) return true;
  // Exact single-token STOP variants
  const token = normalized.split(" ")[0] ?? "";
  return token === "STOP" || token === "UNSUBSCRIBE";
}

export function isMeaningfulInboundReply(input: {
  messageType: WhatsAppInboundMessageType;
  bodyText: string | null;
}): boolean {
  if (isWhatsAppOptOutText(input.bodyText)) return false;
  if (input.messageType === "TEXT") {
    return Boolean(input.bodyText && input.bodyText.trim().length > 0);
  }
  return input.messageType !== "UNKNOWN";
}

export function computeServiceWindowExpiresAt(inboundAt: Date | string): Date {
  const start = inboundAt instanceof Date ? inboundAt : new Date(inboundAt);
  return new Date(start.getTime() + WHATSAPP_CUSTOMER_SERVICE_WINDOW_MS);
}

/** Delivery status ordering — never downgrade READ→DELIVERED or past FAILED for soft updates. */
export function shouldApplyWhatsAppDeliveryStatus(input: {
  current: string | null | undefined;
  next: WhatsAppDeliveryStatusRank;
}): boolean {
  const current = String(input.current ?? "").toUpperCase();
  const next = input.next;
  if (current === next) return true;
  if (current === "FAILED") return next === "FAILED";
  if (current === "READ") return next === "READ" || next === "FAILED";
  if (current === "DELIVERED") {
    return next === "READ" || next === "FAILED" || next === "DELIVERED";
  }
  if (current === "SENT" || current === "PROCESSING" || current === "PENDING" || !current) {
    return true;
  }
  return false;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function mapInboundType(rawType: string): WhatsAppInboundMessageType {
  switch (rawType) {
    case "text":
      return "TEXT";
    case "image":
      return "IMAGE";
    case "document":
      return "DOCUMENT";
    case "audio":
      return "AUDIO";
    case "video":
      return "VIDEO";
    case "button":
    case "interactive":
      return "BUTTON";
    default:
      return "UNKNOWN";
  }
}

function extractMediaMeta(
  message: Record<string, unknown>,
  rawType: string,
): {
  mediaId: string | null;
  mediaMimeType: string | null;
  mediaSha256: string | null;
  mediaFilename: string | null;
} {
  const block = asRecord(message[rawType]);
  if (!block) {
    return { mediaId: null, mediaMimeType: null, mediaSha256: null, mediaFilename: null };
  }
  return {
    mediaId: asString(block.id)?.slice(0, 256) ?? null,
    mediaMimeType: asString(block.mime_type)?.slice(0, 120) ?? null,
    mediaSha256: asString(block.sha256)?.slice(0, 128) ?? null,
    mediaFilename: asString(block.filename)?.slice(0, 240) ?? null,
  };
}

function extractBody(message: Record<string, unknown>, rawType: string): {
  bodyText: string | null;
  buttonReplyId: string | null;
  listReplyId: string | null;
  messageType: WhatsAppInboundMessageType;
} {
  if (rawType === "text") {
    const text = asRecord(message.text);
    return {
      bodyText: asString(text?.body)?.slice(0, 4096) ?? null,
      buttonReplyId: null,
      listReplyId: null,
      messageType: "TEXT",
    };
  }
  if (rawType === "button") {
    const button = asRecord(message.button);
    return {
      bodyText: asString(button?.text)?.slice(0, 4096) ?? null,
      buttonReplyId: asString(button?.payload)?.slice(0, 256) ?? null,
      listReplyId: null,
      messageType: "BUTTON",
    };
  }
  if (rawType === "interactive") {
    const interactive = asRecord(message.interactive);
    const type = asString(interactive?.type);
    if (type === "button_reply") {
      const reply = asRecord(interactive?.button_reply);
      return {
        bodyText: asString(reply?.title)?.slice(0, 4096) ?? null,
        buttonReplyId: asString(reply?.id)?.slice(0, 256) ?? null,
        listReplyId: null,
        messageType: "BUTTON",
      };
    }
    if (type === "list_reply") {
      const reply = asRecord(interactive?.list_reply);
      return {
        bodyText: asString(reply?.title)?.slice(0, 4096) ?? null,
        buttonReplyId: null,
        listReplyId: asString(reply?.id)?.slice(0, 256) ?? null,
        messageType: "LIST",
      };
    }
    return {
      bodyText: null,
      buttonReplyId: null,
      listReplyId: null,
      messageType: "UNKNOWN",
    };
  }
  if (rawType === "image" || rawType === "document" || rawType === "audio" || rawType === "video") {
    const block = asRecord(message[rawType]);
    return {
      bodyText: asString(block?.caption)?.slice(0, 4096) ?? null,
      buttonReplyId: null,
      listReplyId: null,
      messageType: mapInboundType(rawType),
    };
  }
  return {
    bodyText: null,
    buttonReplyId: null,
    listReplyId: null,
    messageType: "UNKNOWN",
  };
}

/**
 * Extract inbound messages and status events from a Meta Cloud API webhook payload.
 */
export function extractWhatsAppWebhookEntities(payload: unknown): {
  inbound: ExtractedWhatsAppInboundMessage[];
  statuses: ExtractedWhatsAppStatusEvent[];
} {
  const inbound: ExtractedWhatsAppInboundMessage[] = [];
  const statuses: ExtractedWhatsAppStatusEvent[] = [];
  const root = asRecord(payload);
  if (!root) return { inbound, statuses };
  const entries = Array.isArray(root.entry) ? root.entry : [];

  for (const entry of entries) {
    const entryObj = asRecord(entry);
    const changes = Array.isArray(entryObj?.changes) ? entryObj!.changes : [];
    for (const change of changes) {
      const changeObj = asRecord(change);
      const value = asRecord(changeObj?.value);
      if (!value) continue;
      const metadata = asRecord(value.metadata);
      const phoneNumberId = asString(metadata?.phone_number_id) ?? "";
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const contact0 = asRecord(contacts[0]);
      const profile = asRecord(contact0?.profile);
      const contactWaId = asString(contact0?.wa_id) ?? "";
      const contactName = asString(profile?.name);

      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const message of messages) {
        const msg = asRecord(message);
        if (!msg) continue;
        const providerMessageId = asString(msg.id);
        if (!providerMessageId) continue;
        const from = asString(msg.from) ?? contactWaId;
        const rawType = asString(msg.type) ?? "unknown";
        const body = extractBody(msg, rawType);
        const media = extractMediaMeta(msg, rawType);
        const tsRaw = asString(msg.timestamp);
        const timestamp =
          tsRaw && /^\d+$/.test(tsRaw)
            ? new Date(Number(tsRaw) * 1000).toISOString()
            : tsRaw;
        inbound.push({
          providerMessageId: providerMessageId.slice(0, 256),
          waId: (from || contactWaId).slice(0, 128),
          mobileE164: normalizeWhatsAppE164(from ? `+${from.replace(/\D/g, "")}` : null) ??
            normalizeWhatsAppE164(from),
          phoneNumberId,
          timestamp,
          messageType: body.messageType,
          rawType: rawType.slice(0, 80),
          bodyText: body.bodyText ?? (contactName ? null : null),
          buttonReplyId: body.buttonReplyId,
          listReplyId: body.listReplyId,
          mediaId: media.mediaId,
          mediaMimeType: media.mediaMimeType,
          mediaSha256: media.mediaSha256,
          mediaFilename: media.mediaFilename,
        });
      }

      const statusRows = Array.isArray(value.statuses) ? value.statuses : [];
      for (const status of statusRows) {
        const row = asRecord(status);
        if (!row) continue;
        const providerMessageId = asString(row.id);
        const statusValue = asString(row.status);
        if (!providerMessageId || !statusValue) continue;
        const errors = Array.isArray(row.errors) ? row.errors : [];
        const err0 = asRecord(errors[0]);
        const tsRaw = asString(row.timestamp);
        const timestamp =
          tsRaw && /^\d+$/.test(tsRaw)
            ? new Date(Number(tsRaw) * 1000).toISOString()
            : tsRaw;
        statuses.push({
          providerMessageId: providerMessageId.slice(0, 256),
          status: statusValue.toLowerCase(),
          phoneNumberId,
          timestamp,
          error:
            asString(err0?.title)?.slice(0, 500) ??
            asString(err0?.message)?.slice(0, 500) ??
            null,
        });
      }
    }
  }

  return { inbound, statuses };
}

export type LeadMatchResult =
  | { kind: "MATCHED"; leadId: string; assignedCounsellorUserId: string | null }
  | { kind: "UNMATCHED" }
  | { kind: "AMBIGUOUS"; leadIds: string[] };

export function resolveWhatsAppLeadMatch(
  leads: Array<{ id: string; assigned_to_user_id?: string | null }>,
): LeadMatchResult {
  if (leads.length === 0) return { kind: "UNMATCHED" };
  if (leads.length > 1) {
    return { kind: "AMBIGUOUS", leadIds: leads.map((l) => l.id) };
  }
  const lead = leads[0]!;
  return {
    kind: "MATCHED",
    leadId: lead.id,
    assignedCounsellorUserId: lead.assigned_to_user_id ?? null,
  };
}

export function conversationStatusForMatch(
  match: LeadMatchResult,
  optedOut: boolean,
): WhatsAppConversationStatus {
  if (optedOut) return "OPTED_OUT";
  if (match.kind === "UNMATCHED") return "UNMATCHED";
  if (match.kind === "AMBIGUOUS") return "AMBIGUOUS";
  return "OPEN";
}
