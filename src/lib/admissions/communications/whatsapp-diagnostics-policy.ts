/**
 * WhatsApp diagnostics — pure policy.
 * Staff-number allowlist only (exact E.164). Never students. Never wildcards.
 *
 * Allowlist sources:
 * 1. Optional server env ADMISSIONS_WHATSAPP_DIAGNOSTIC_ALLOWLIST
 *    Formats (comma / semicolon / newline separated):
 *      +919876543210
 *      +919876543210|Lab phone
 */

import {
  isValidWhatsAppE164,
  normalizeWhatsAppE164,
} from "@/lib/admissions/communications/whatsapp-security";

export const ADMISSION_WHATSAPP_DIAGNOSTIC_TEMPLATE_CODE = "WHATSAPP_LIVE_QA" as const;

export const ADMISSION_WHATSAPP_DIAGNOSTIC_MAX_ATTEMPTS = 1;

export const ADMISSION_WHATSAPP_DIAGNOSTIC_RATE_LIMIT_PER_HOUR = 3;

export const ADMISSION_WHATSAPP_DIAGNOSTIC_ALLOWLIST_MAX = 10;

export const ADMISSION_WHATSAPP_DIAGNOSTIC_IDEMPOTENCY_PREFIX = "qa-wa-diagnostic:";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type WhatsAppDiagnosticRecipientEntry = {
  /** Digits-only E.164 (no +) — selection value. */
  e164: string;
  /** Display form with +. */
  display: string;
  label: string;
};

export function sanitizeWhatsAppDiagnosticLabel(label: string): string {
  return String(label ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function isForbiddenWhatsAppDiagnosticPattern(raw: string): boolean {
  const value = String(raw ?? "").trim();
  if (!value) return true;
  if (value.includes("*") || value.includes("?") || value.includes("%")) return true;
  if (/[A-Za-z]/.test(value.replace(/\s/g, ""))) return true;
  return false;
}

export function normalizeWhatsAppDiagnosticRecipient(raw: string): string | null {
  if (isForbiddenWhatsAppDiagnosticPattern(raw)) return null;
  return normalizeWhatsAppE164(raw);
}

export function isWhatsAppDiagnosticRecipientAllowed(
  raw: string,
  allowlistEnv: string | null | undefined,
): boolean {
  const normalized = normalizeWhatsAppDiagnosticRecipient(raw);
  if (!normalized) return false;
  return resolveWhatsAppDiagnosticAllowlist(allowlistEnv).some((e) => e.e164 === normalized);
}

export function resolveWhatsAppDiagnosticAllowlist(
  allowlistEnv: string | null | undefined,
): WhatsAppDiagnosticRecipientEntry[] {
  const entries: WhatsAppDiagnosticRecipientEntry[] = [];
  const seen = new Set<string>();
  const raw = String(allowlistEnv ?? "");
  for (const part of raw.split(/[\n,;]+/)) {
    const piece = part.trim();
    if (!piece) continue;
    const [numberPart, ...labelParts] = piece.split("|");
    if (isForbiddenWhatsAppDiagnosticPattern(numberPart ?? "")) continue;
    const e164 = normalizeWhatsAppE164(numberPart);
    if (!e164 || !isValidWhatsAppE164("+" + e164)) continue;
    if (seen.has(e164)) continue;
    seen.add(e164);
    const label =
      sanitizeWhatsAppDiagnosticLabel(labelParts.join("|")) || `QA handset (+${e164.slice(-4)})`;
    entries.push({ e164, display: `+${e164}`, label });
    if (entries.length >= ADMISSION_WHATSAPP_DIAGNOSTIC_ALLOWLIST_MAX) break;
  }
  return entries;
}

export function isWhatsAppDiagnosticOperationKey(value: string): boolean {
  return UUID_RE.test(String(value ?? "").trim());
}

export function whatsappDiagnosticJobIdempotencyKey(operationKey: string) {
  return `${ADMISSION_WHATSAPP_DIAGNOSTIC_IDEMPOTENCY_PREFIX}${String(operationKey).trim()}`;
}

export function isWhatsAppDiagnosticCommunicationJob(job: {
  trigger_source?: string | null;
  idempotency_key?: string | null;
}): boolean {
  if (job.trigger_source === "DIAGNOSTIC" && String(job.idempotency_key ?? "").startsWith(ADMISSION_WHATSAPP_DIAGNOSTIC_IDEMPOTENCY_PREFIX)) {
    return true;
  }
  return String(job.idempotency_key ?? "").startsWith(ADMISSION_WHATSAPP_DIAGNOSTIC_IDEMPOTENCY_PREFIX);
}

/** Manual WhatsApp send idempotency — requires client operation UUID. */
export function manualWhatsAppJobIdempotencyKey(operationKey: string) {
  return `manual-wa:${String(operationKey).trim()}`;
}
