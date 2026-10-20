/**
 * Email diagnostics (SMTP acceptance) — pure policy.
 * Fixed template, allowlisted recipients, one provider attempt per operation.
 */

export const ADMISSION_EMAIL_DIAGNOSTIC_TEMPLATE_CODE = "SMTP_LIVE_QA" as const;

/** Internal QA recipients only — never applicant addresses. */
export const ADMISSION_EMAIL_DIAGNOSTIC_RECIPIENT_ALLOWLIST = [
  "admission@issm.in",
] as const;

export const ADMISSION_EMAIL_DIAGNOSTIC_MAX_ATTEMPTS = 1;

/** Rolling-window cap per institution (cross-request / cross-instance via DB counts). */
export const ADMISSION_EMAIL_DIAGNOSTIC_RATE_LIMIT_PER_HOUR = 5;

export const ADMISSION_EMAIL_DIAGNOSTIC_IDEMPOTENCY_PREFIX = "qa-diagnostic:";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeDiagnosticRecipient(email: string) {
  return String(email ?? "").trim().toLowerCase();
}

export function isDiagnosticRecipientAllowed(email: string) {
  const normalized = normalizeDiagnosticRecipient(email);
  return (ADMISSION_EMAIL_DIAGNOSTIC_RECIPIENT_ALLOWLIST as readonly string[]).includes(
    normalized,
  );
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
