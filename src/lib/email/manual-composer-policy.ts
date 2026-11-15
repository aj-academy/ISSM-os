/**
 * Shared policy for the reusable in-app manual email composer.
 * Pure helpers — no I/O. Used by Admissions, Academics and Placements entry points.
 */

export const MANUAL_EMAIL_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const MANUAL_EMAIL_ATTACHMENT_MAX_COUNT = 5;
export const MANUAL_EMAIL_SUBJECT_MAX = 200;
export const MANUAL_EMAIL_BODY_MAX = 50_000;
export const MANUAL_EMAIL_RECIPIENT_MAX = 25;

export const MANUAL_EMAIL_ALLOWED_ATTACHMENT_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;

export function normalizeEmailAddress(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidComposerEmail(raw: string): boolean {
  const value = normalizeEmailAddress(raw);
  return value.length <= 254 && EMAIL_RE.test(value);
}

export function parseRecipientList(raw: string | readonly string[] | null | undefined): string[] {
  const parts = Array.isArray(raw)
    ? raw
    : String(raw ?? "")
        .split(/[,;\n]+/)
        .map((part) => part.trim())
        .filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const email = normalizeEmailAddress(part);
    if (!isValidComposerEmail(email) || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
    if (out.length >= MANUAL_EMAIL_RECIPIENT_MAX) break;
  }
  return out;
}

export function redactEmailForDisplay(email: string): string {
  const value = normalizeEmailAddress(email);
  const at = value.indexOf("@");
  if (at <= 1) return "***";
  return `${value.slice(0, 1)}***${value.slice(at)}`;
}

export function validateManualComposerInput(input: {
  to: string | readonly string[];
  cc?: string | readonly string[] | null;
  bcc?: string | readonly string[] | null;
  subject: string;
  bodyText: string;
  bodyHtml?: string | null;
  attachmentCount?: number;
}):
  | {
      ok: true;
      to: string[];
      cc: string[];
      bcc: string[];
      subject: string;
      bodyText: string;
      bodyHtml: string | null;
    }
  | { ok: false; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const to = parseRecipientList(input.to);
  const cc = parseRecipientList(input.cc);
  const bcc = parseRecipientList(input.bcc);
  const subject = input.subject.trim();
  const bodyText = input.bodyText.trim();
  const bodyHtml = (input.bodyHtml ?? "").trim() || null;

  if (to.length === 0) fieldErrors.to = "At least one valid To recipient is required.";
  if (subject.length === 0) fieldErrors.subject = "Subject is required.";
  if (subject.length > MANUAL_EMAIL_SUBJECT_MAX) {
    fieldErrors.subject = `Subject must be ${MANUAL_EMAIL_SUBJECT_MAX} characters or fewer.`;
  }
  if (bodyText.length === 0) fieldErrors.bodyText = "Message body is required.";
  if (bodyText.length > MANUAL_EMAIL_BODY_MAX) {
    fieldErrors.bodyText = `Message body must be ${MANUAL_EMAIL_BODY_MAX} characters or fewer.`;
  }
  if ((bodyHtml?.length ?? 0) > MANUAL_EMAIL_BODY_MAX) {
    fieldErrors.bodyHtml = `HTML body must be ${MANUAL_EMAIL_BODY_MAX} characters or fewer.`;
  }
  const totalRecipients = to.length + cc.length + bcc.length;
  if (totalRecipients > MANUAL_EMAIL_RECIPIENT_MAX) {
    fieldErrors.to = `At most ${MANUAL_EMAIL_RECIPIENT_MAX} recipients are allowed across To, CC and BCC.`;
  }
  if ((input.attachmentCount ?? 0) > MANUAL_EMAIL_ATTACHMENT_MAX_COUNT) {
    fieldErrors.attachments = `At most ${MANUAL_EMAIL_ATTACHMENT_MAX_COUNT} attachments are allowed.`;
  }

  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return { ok: true, to, cc, bcc, subject, bodyText, bodyHtml };
}

export function isAllowedManualAttachment(input: {
  contentType: string;
  sizeBytes: number;
}): { ok: true } | { ok: false; reason: string } {
  const type = input.contentType.trim().toLowerCase();
  if (!(MANUAL_EMAIL_ALLOWED_ATTACHMENT_TYPES as readonly string[]).includes(type)) {
    return { ok: false, reason: "Attachment type is not permitted." };
  }
  if (input.sizeBytes <= 0 || input.sizeBytes > MANUAL_EMAIL_ATTACHMENT_MAX_BYTES) {
    return {
      ok: false,
      reason: `Each attachment must be between 1 byte and ${MANUAL_EMAIL_ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB.`,
    };
  }
  return { ok: true };
}

/** Strip dangerous tags/attrs from staff HTML before queue/storage. Not a full XSS sandbox. */
export function sanitizeManualEmailHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

/** Worker helper: only CLEAN attachments may leave the institution. */
export function attachmentMayBeDispatched(scanStatus: string | null | undefined) {
  return (scanStatus ?? "").toUpperCase() === "CLEAN";
}

/**
 * Attachments stay disabled until a verified malware scan/quarantine pipeline
 * is configured. Local allowlist marking is NOT Production-safe.
 */
export function isManualEmailAttachmentsEnabled(
  raw: string | undefined | null = process.env.ISSM_EMAIL_ATTACHMENTS_ENABLED,
): boolean {
  return String(raw ?? "").trim().toLowerCase() === "true";
}
