/**
 * Pure helpers for WhatsApp counsellor inbox (W4). No I/O.
 */

export const WHATSAPP_INBOX_SCOPES = [
  "ALL",
  "MY",
  "UNASSIGNED",
  "UNMATCHED",
  "AMBIGUOUS",
  "OPEN",
  "CLOSED",
  "OPTED_OUT",
] as const;
export type WhatsAppInboxScope = (typeof WHATSAPP_INBOX_SCOPES)[number];

export const WHATSAPP_SESSION_BODY_KEY = "__wa_session_body__";
export const WHATSAPP_SESSION_MEDIA_LINK_KEY = "__wa_session_media_link__";
export const WHATSAPP_SESSION_MEDIA_TYPE_KEY = "__wa_session_media_type__";
export const WHATSAPP_SESSION_MEDIA_FILENAME_KEY = "__wa_session_media_filename__";
export const WHATSAPP_CONVERSATION_ID_KEY = "__wa_conversation_id__";

export function isWhatsAppInboxScope(value: string): value is WhatsAppInboxScope {
  return (WHATSAPP_INBOX_SCOPES as readonly string[]).includes(value);
}

export function previewWhatsAppBody(input: {
  bodyText?: string | null;
  messageType?: string | null;
}): string {
  const text = String(input.bodyText ?? "").trim();
  if (text) return text.slice(0, 280);
  switch (String(input.messageType ?? "").toUpperCase()) {
    case "IMAGE":
      return "[Image]";
    case "DOCUMENT":
      return "[Document]";
    case "AUDIO":
      return "[Audio]";
    case "VIDEO":
      return "[Video]";
    case "BUTTON":
      return "[Button reply]";
    case "LIST":
      return "[List reply]";
    case "TEMPLATE":
      return "[Template]";
    default:
      return "[Message]";
  }
}

export function isWhatsAppSessionWindowOpen(
  expiresAt: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!expiresAt) return false;
  const expires = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  if (Number.isNaN(expires.getTime())) return false;
  return expires.getTime() > now.getTime();
}

export function canCounsellorReplyToConversation(input: {
  canManageLeadOps: boolean;
  canManageLeads: boolean;
  actorUserId: string;
  assignedCounsellorUserId: string | null;
  status: string;
}): boolean {
  if (!input.canManageLeads) return false;
  if (input.status === "OPTED_OUT" || input.status === "CLOSED") {
    return input.canManageLeadOps;
  }
  if (input.canManageLeadOps) return true;
  return input.assignedCounsellorUserId === input.actorUserId;
}

export function canManageWhatsAppAssignment(input: {
  canManageLeadOps: boolean;
}): boolean {
  return input.canManageLeadOps;
}

export function canLinkWhatsAppLead(input: {
  canManageLeadOps: boolean;
  status: string;
}): boolean {
  if (!input.canManageLeadOps) return false;
  return input.status === "UNMATCHED" || input.status === "AMBIGUOUS" || input.status === "OPEN";
}

export function staffDeliveryLabel(status: string | null | undefined): string {
  switch (String(status ?? "").toUpperCase()) {
    case "RECEIVED":
      return "Received";
    case "SENT":
      return "Sent";
    case "DELIVERED":
      return "Delivered";
    case "READ":
      return "Read";
    case "FAILED":
      return "Failed";
    default:
      return "Queued";
  }
}

export function sanitizeSessionText(body: string): string | null {
  const text = String(body ?? "").trim();
  if (!text || text.length > 4096) return null;
  return text;
}

export const WHATSAPP_MEDIA_ALLOWED_MIME = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "audio/mpeg",
  "audio/ogg",
  "video/mp4",
] as const;

/** Soft client/server size hint (bytes). Meta limits still apply at send time. */
export const WHATSAPP_MEDIA_MAX_BYTES = 16 * 1024 * 1024;

export function isAllowedWhatsAppMediaMime(mime: string | null | undefined): boolean {
  if (!mime) return false;
  const normalized = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  return (WHATSAPP_MEDIA_ALLOWED_MIME as readonly string[]).includes(normalized);
}
