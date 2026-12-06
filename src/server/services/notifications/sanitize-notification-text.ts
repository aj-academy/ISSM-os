import "server-only";

/** Strip sensitive PII before persisting or showing notification text. */
export function sanitizeNotificationText(raw: string, maxLength = 220): string {
  const cleaned = String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/(?:\+?\d[\d\s-]{7,}\d)/g, "[redacted-phone]")
    .replace(/(?:bearer\s+\S+|sb_secret_\S+|re_[a-zA-Z0-9_]+|sk_[a-zA-Z0-9_]+)/gi, "[redacted]")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned) return "Notification update";
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}
