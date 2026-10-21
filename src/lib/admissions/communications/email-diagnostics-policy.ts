/**
 * Email diagnostics (SMTP acceptance) — pure policy.
 * Fixed template, explicitly approved recipients only, one provider attempt per operation.
 *
 * Allowlist sources (union, exact emails only — never wildcards / domain opens):
 * 1. Built-in baseline: admission@issm.in
 * 2. Optional server env ADMISSIONS_EMAIL_DIAGNOSTIC_ALLOWLIST
 *    Formats (comma / semicolon / newline separated):
 *      user@example.com
 *      user@example.com|Friendly label
 */

export const ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE = "SMTP_LIVE_QA" as const;

/** Built-in baseline — always allowed unless omitted from a future explicit deny list. */
export const ADMISSION_EMAIL_DIAGNOSTIC_BASELINE_RECIPIENTS = [
  "admission@issm.in",
] as const;

/**
 * @deprecated Prefer resolveDiagnosticRecipientAllowlist() — kept as the compile-time baseline.
 * Runtime allowlist may be extended via ADMISSIONS_EMAIL_DIAGNOSTIC_ALLOWLIST.
 */
export const ADMISSION_EMAIL_DIAGNOSTIC_RECIPIENT_ALLOWLIST =
  ADMISSION_EMAIL_DIAGNOSTIC_BASELINE_RECIPIENTS;

export const ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS = 1;

/** Rolling-window cap per institution (cross-request / cross-instance via DB counts). */
export const ADMISSION_EMAIL_DIAGNOSTIC_RATE_LIMIT_PER_HOUR = 5;

/** Hard cap on configured allowlist size (baseline + env). */
export const ADMISSION_EMAIL_DIAGNOSTIC_ALLOWLIST_MAX = 20;

export const ADMISSION_EMAIL_DIAGNOSTIC_IDEMPOTENCY_PREFIX = "qa-diagnostic:";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Exact mailbox only — no wildcards, no domain-only entries. */
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

export type DiagnosticMailboxKind = "internal" | "gmail" | "outlook" | "yahoo" | "other";

export type DiagnosticRecipientEntry = {
  email: string;
  label: string;
  mailboxKind: DiagnosticMailboxKind;
};

export function normalizeDiagnosticRecipient(email: string) {
  return String(email ?? "").trim().toLowerCase();
}

/**
 * Defense-in-depth for UI labels: strip angle brackets so env-supplied labels
 * cannot form HTML-like tags if ever rendered unsafely. React text nodes remain primary XSS defense.
 */
export function sanitizeDiagnosticRecipientLabel(label: string): string {
  return String(label ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function inferDiagnosticMailboxKind(email: string): DiagnosticMailboxKind {
  const normalized = normalizeDiagnosticRecipient(email);
  const at = normalized.lastIndexOf("@");
  if (at < 0) return "other";
  const domain = normalized.slice(at + 1);
  if (domain === "issm.in" || domain.endsWith(".issm.in")) return "internal";
  if (domain === "gmail.com" || domain === "googlemail.com") return "gmail";
  if (
    domain === "outlook.com" ||
    domain === "hotmail.com" ||
    domain === "live.com" ||
    domain === "msn.com"
  ) {
    return "outlook";
  }
  if (domain === "yahoo.com" || domain === "ymail.com" || domain === "yahoo.co.in") {
    return "yahoo";
  }
  return "other";
}

function defaultLabelFor(email: string, mailboxKind: DiagnosticMailboxKind): string {
  switch (mailboxKind) {
    case "internal":
      return "Internal ISSM";
    case "gmail":
      return "Gmail QA (ISSM-controlled)";
    case "outlook":
      return "Outlook QA (ISSM-controlled)";
    case "yahoo":
      return "Yahoo QA (ISSM-controlled)";
    default:
      return `External QA (${email})`;
  }
}

/**
 * Reject domain wildcards and open patterns. Exact addresses only.
 */
export function isForbiddenDiagnosticRecipientPattern(raw: string): boolean {
  const value = String(raw ?? "").trim().toLowerCase();
  if (!value) return true;
  if (value.includes("*") || value.includes("?") || value.includes("%")) return true;
  if (value.startsWith("@")) return true;
  if (value.endsWith("@") || value.includes("@.") || value.includes("..")) return true;
  // Domain-only / role-less patterns
  if (!value.includes("@")) return true;
  const [local, domain] = value.split("@");
  if (!local || !domain) return true;
  if (local === "*" || domain.startsWith("*") || domain.startsWith(".")) return true;
  return false;
}

export function isValidDiagnosticRecipientEmail(email: string): boolean {
  const normalized = normalizeDiagnosticRecipient(email);
  if (isForbiddenDiagnosticRecipientPattern(normalized)) return false;
  return EMAIL_RE.test(normalized);
}

/**
 * Parse env allowlist text into exact recipient entries.
 * Invalid / wildcard tokens are skipped (never widen the allowlist).
 */
export function parseDiagnosticAllowlistEnv(raw: string | undefined | null): DiagnosticRecipientEntry[] {
  const text = String(raw ?? "");
  if (!text.trim()) return [];

  const tokens = text
    .split(/[\n,;]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.startsWith("#"));

  const out: DiagnosticRecipientEntry[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    const [emailPart, ...labelParts] = token.split("|");
    const email = normalizeDiagnosticRecipient(emailPart ?? "");
    if (!isValidDiagnosticRecipientEmail(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    const mailboxKind = inferDiagnosticMailboxKind(email);
    const rawLabel = labelParts.join("|").trim();
    const label = sanitizeDiagnosticRecipientLabel(
      rawLabel || defaultLabelFor(email, mailboxKind),
    );
    out.push({
      email,
      label: label || defaultLabelFor(email, mailboxKind),
      mailboxKind,
    });
    if (out.length >= ADMISSION_EMAIL_DIAGNOSTIC_ALLOWLIST_MAX) break;
  }

  return out;
}

/**
 * Resolve the effective allowlist: baseline ∪ env entries (exact emails only).
 */
export function resolveDiagnosticRecipientAllowlist(
  envRaw?: string | null,
): DiagnosticRecipientEntry[] {
  const byEmail = new Map<string, DiagnosticRecipientEntry>();

  for (const email of ADMISSION_EMAIL_DIAGNOSTIC_BASELINE_RECIPIENTS) {
    const normalized = normalizeDiagnosticRecipient(email);
    const mailboxKind = inferDiagnosticMailboxKind(normalized);
    byEmail.set(normalized, {
      email: normalized,
      label: sanitizeDiagnosticRecipientLabel(defaultLabelFor(normalized, mailboxKind)),
      mailboxKind,
    });
  }

  for (const entry of parseDiagnosticAllowlistEnv(envRaw)) {
    byEmail.set(entry.email, entry);
  }

  return [...byEmail.values()].slice(0, ADMISSION_EMAIL_DIAGNOSTIC_ALLOWLIST_MAX);
}

export function diagnosticRecipientEmails(
  envRaw?: string | null,
): readonly string[] {
  return resolveDiagnosticRecipientAllowlist(envRaw).map((e) => e.email);
}

export function isDiagnosticRecipientAllowed(
  email: string,
  envRaw?: string | null,
) {
  const normalized = normalizeDiagnosticRecipient(email);
  if (!isValidDiagnosticRecipientEmail(normalized)) return false;
  return diagnosticRecipientEmails(envRaw).includes(normalized);
}

export function isDiagnosticOperationKey(operationKey: string) {
  return UUID_RE.test(String(operationKey ?? "").trim());
}

export function diagnosticJobIdempotencyKey(operationKey: string) {
  const key = String(operationKey ?? "").trim().toLowerCase();
  return `${ADMISSION_EMAIL_DIAGNOSTIC_IDEMPOTENCY_PREFIX}${key}`;
}

export function isDiagnosticIdempotencyKey(idempotencyKey: string | null | undefined) {
  return String(idempotencyKey ?? "").startsWith(ADMISSION_EMAIL_DIAGNOSTIC_IDEMPOTENCY_PREFIX);
}

export function isDiagnosticCommunicationJob(job: {
  trigger_source?: string | null;
  idempotency_key?: string | null;
  max_attempts?: number | null;
}) {
  if (job.trigger_source === "DIAGNOSTIC") return true;
  if (isDiagnosticIdempotencyKey(job.idempotency_key)) return true;
  if (job.max_attempts === ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS) {
    return isDiagnosticIdempotencyKey(job.idempotency_key);
  }
  return false;
}

export function effectiveCommunicationMaxAttempts(job: {
  max_attempts?: number | null;
}): number {
  const perJob = job.max_attempts;
  if (typeof perJob === "number" && Number.isFinite(perJob) && perJob >= 1) {
    return Math.floor(perJob);
  }
  return 6;
}
