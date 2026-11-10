/**
 * Inbound email replies — feature gate (pure).
 * Default OFF. Requires explicit ISSM_EMAIL_INBOUND_ENABLED=true plus provider DNS/webhook setup.
 */

export function isEmailInboundEnabled(raw: string | undefined | null = process.env.ISSM_EMAIL_INBOUND_ENABLED): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

export type ParsedInboundEmailIdentity = {
  /** Provider message id — used for idempotency. */
  providerMessageId: string;
  fromEmail: string | null;
  toEmail: string | null;
  subject: string | null;
  inReplyTo: string | null;
  /** Never include raw body in logs or CRM remarks. */
  hasAttachments: boolean;
};

/**
 * Extract identity fields from a Resend-style inbound webhook payload without retaining body content.
 */
export function parseResendInboundIdentity(payload: unknown): ParsedInboundEmailIdentity | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : root;
  const providerMessageId =
    (typeof data.email_id === "string" && data.email_id.trim()) ||
    (typeof data.id === "string" && data.id.trim()) ||
    (typeof root.id === "string" && root.id.trim()) ||
    "";
  if (!providerMessageId) return null;

  const fromRaw = data.from ?? data.sender;
  const toRaw = data.to ?? data.recipient;
  const fromEmail = extractFirstEmail(fromRaw);
  const toEmail = extractFirstEmail(toRaw);
  const subject = typeof data.subject === "string" ? data.subject.trim().slice(0, 200) : null;
  const headers = data.headers;
  let inReplyTo: string | null = null;
  if (Array.isArray(headers)) {
    for (const header of headers) {
      if (!header || typeof header !== "object") continue;
      const h = header as { name?: unknown; value?: unknown };
      if (String(h.name ?? "").toLowerCase() === "in-reply-to" && typeof h.value === "string") {
        inReplyTo = h.value.trim().slice(0, 300) || null;
        break;
      }
    }
  }
  const attachments = data.attachments;
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;

  return {
    providerMessageId,
    fromEmail,
    toEmail,
    subject,
    inReplyTo,
    hasAttachments,
  };
}

function extractFirstEmail(value: unknown): string | null {
  if (typeof value === "string") {
    const match = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    return match ? match[0].toLowerCase() : null;
  }
  if (Array.isArray(value) && value.length > 0) return extractFirstEmail(value[0]);
  if (value && typeof value === "object") {
    const obj = value as { email?: unknown; address?: unknown };
    if (typeof obj.email === "string") return extractFirstEmail(obj.email);
    if (typeof obj.address === "string") return extractFirstEmail(obj.address);
  }
  return null;
}

/** Privacy-safe CRM remark — never includes message body. */
export function inboundCrmRemark(identity: ParsedInboundEmailIdentity): string {
  const subject = identity.subject ? identity.subject.replace(/[<>]/g, "").slice(0, 120) : "(no subject)";
  const attachmentNote = identity.hasAttachments ? " Attachments present (not stored)." : "";
  return `Inbound email received. Subject: ${subject}.${attachmentNote}`;
}
