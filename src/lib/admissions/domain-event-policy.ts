/**
 * Admissions communications + domain-event policy (pure).
 * Mirrors SQL contracts in admissions communications migrations.
 */
import { safeIntakeErrorMessage } from "@/lib/admissions/intake-policy";

export const ADMISSION_DOMAIN_EVENT_TYPES = [
  "LEAD_CREATED",
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
  "LEAD_QUALIFIED",
  "LEAD_CONVERTED",
  "APPLICATION_CREATED",
  "APPLICATION_SUBMITTED",
  "DOCUMENT_UPLOADED",
  "DOCUMENT_UNDER_REVIEW",
  "DOCUMENT_VERIFIED",
  "DOCUMENT_REJECTED",
  "DOCUMENT_REUPLOAD_REQUIRED",
  "ELIGIBILITY_REVIEW_STARTED",
  "ELIGIBILITY_DECIDED",
  "ASSESSMENT_SCHEDULED",
  "ASSESSMENT_RESCHEDULED",
  "ASSESSMENT_COMPLETED",
  "ASSESSMENT_PASSED",
  "ASSESSMENT_FAILED",
  "ASSESSMENT_CANCELLED",
  "INTERVIEW_SCHEDULED",
  "INTERVIEW_RESCHEDULED",
  "INTERVIEW_STARTED",
  "INTERVIEW_COMPLETED",
  "INTERVIEW_CANCELLED",
  "INTERVIEW_NO_SHOW",
  "SELECTION_RECORDED",
  "SELECTION_SELECTED",
  "SELECTION_WAITLISTED",
  "SELECTION_REJECTED",
  "SELECTION_HOLD",
  "OFFER_CREATED",
  "OFFER_ISSUED",
  "OFFER_REISSUED",
  "OFFER_ACCEPTED",
  "OFFER_DECLINED",
  "OFFER_EXPIRED",
  "OFFER_WITHDRAWN",
  "ADMISSION_CONFIRMED",
  "ADMISSION_CANCELLED",
  "STUDENT_HANDOVER_STARTED",
  "STUDENT_HANDOVER_COMPLETED",
  "STUDENT_HANDOVER_NEEDS_REVIEW",
  "STUDENT_HANDOVER_FAILED",
  "REMINDER_DUE",
] as const;
export type AdmissionDomainEventType = (typeof ADMISSION_DOMAIN_EVENT_TYPES)[number];

export const ADMISSION_DOMAIN_EVENT_AGGREGATE_TYPES = [
  "ADMISSION_LEAD",
  "ADMISSION_APPLICATION",
  "ADMISSION_DOCUMENT",
  "ADMISSION_ELIGIBILITY",
  "ADMISSION_ASSESSMENT",
  "ADMISSION_INTERVIEW",
  "ADMISSION_SELECTION",
  "ADMISSION_OFFER",
  "ADMISSION_CONFIRMATION",
  "ADMISSION_HANDOVER",
  "ADMISSION_REMINDER",
] as const;
export type AdmissionDomainEventAggregateType =
  (typeof ADMISSION_DOMAIN_EVENT_AGGREGATE_TYPES)[number];

export const ADMISSION_DOMAIN_EVENT_STATUSES = [
  "PENDING",
  "PROCESSING",
  "PROCESSED",
  "FAILED",
  "SKIPPED",
] as const;
export type AdmissionDomainEventStatus = (typeof ADMISSION_DOMAIN_EVENT_STATUSES)[number];

export const ADMISSION_DOMAIN_EVENT_ERROR_CATEGORIES = [
  "PROVIDER_ERROR",
  "RATE_LIMITED",
  "AUTH_ERROR",
  "INVALID_DATA",
  "CONFIG_ERROR",
  "INTERNAL_ERROR",
  "PERMANENT_FAILURE",
  "ATTEMPTS_EXHAUSTED",
] as const;
export type AdmissionDomainEventErrorCategory =
  (typeof ADMISSION_DOMAIN_EVENT_ERROR_CATEGORIES)[number];

export const ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS = 8;
export const ADMISSION_DOMAIN_EVENT_STALE_SECONDS = 600;
export const ADMISSION_DOMAIN_EVENT_BASE_DELAY_SECONDS = 60;
export const ADMISSION_DOMAIN_EVENT_MAX_DELAY_SECONDS = 3600;

export const ADMISSION_COMMUNICATION_CHANNELS = ["WHATSAPP", "EMAIL"] as const;
export type AdmissionCommunicationChannel = (typeof ADMISSION_COMMUNICATION_CHANNELS)[number];

export const ADMISSION_COMMUNICATION_JOB_STATUSES = [
  "PENDING",
  "PROCESSING",
  "SENT",
  "DELIVERED",
  "READ",
  "FAILED",
  "CANCELLED",
  "SKIPPED",
] as const;
export type AdmissionCommunicationJobStatus =
  (typeof ADMISSION_COMMUNICATION_JOB_STATUSES)[number];

export const ADMISSION_COMMUNICATION_RECIPIENT_TYPES = [
  "LEAD",
  "APPLICANT",
  "ASSIGNED_COUNSELLOR",
  "CUSTOM_EMAIL",
] as const;
export type AdmissionCommunicationRecipientType =
  (typeof ADMISSION_COMMUNICATION_RECIPIENT_TYPES)[number];

export const ADMISSION_COMMUNICATION_MAX_ATTEMPTS = 6;
export const ADMISSION_COMMUNICATION_STALE_SECONDS = 600;
export const ADMISSION_IMPORT_STALE_MINUTES = 30;

export function domainEventRetryDelaySeconds(attemptCount: number) {
  const exponent = Math.max(attemptCount - 1, 0);
  return Math.min(
    ADMISSION_DOMAIN_EVENT_BASE_DELAY_SECONDS * 2 ** exponent,
    ADMISSION_DOMAIN_EVENT_MAX_DELAY_SECONDS,
  );
}

export function communicationRetryDelaySeconds(attemptCount: number) {
  const exponent = Math.max(attemptCount - 1, 0);
  return Math.min(60 * 2 ** exponent, 3600);
}

export type DomainEventRetryState = {
  status: AdmissionDomainEventStatus;
  attempt_count: number;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
};

export function isDomainEventClaimable(
  event: DomainEventRetryState,
  options: { now: number; maxAttempts?: number; staleSeconds?: number },
) {
  const maxAttempts = Math.max(options.maxAttempts ?? ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS, 1);
  const staleMs = Math.max(options.staleSeconds ?? ADMISSION_DOMAIN_EVENT_STALE_SECONDS, 60) * 1000;
  if (event.attempt_count >= maxAttempts) return false;
  if (event.status === "PENDING") return true;
  if (event.status === "FAILED") {
    return event.next_attempt_at !== null && Date.parse(event.next_attempt_at) <= options.now;
  }
  if (event.status === "PROCESSING") {
    return event.last_attempt_at !== null && Date.parse(event.last_attempt_at) < options.now - staleMs;
  }
  return false;
}

export function domainEventFailureOutcome(
  event: { attempt_count: number },
  failure: { retryable: boolean; category: AdmissionDomainEventErrorCategory },
  options: { now: number; maxAttempts?: number },
): {
  status: "FAILED";
  next_attempt_at: string | null;
  last_error_category: AdmissionDomainEventErrorCategory;
} {
  const maxAttempts = Math.max(options.maxAttempts ?? ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS, 1);
  const category = failure.category === "ATTEMPTS_EXHAUSTED" ? "INTERNAL_ERROR" : failure.category;
  if (!failure.retryable) return { status: "FAILED", next_attempt_at: null, last_error_category: category };
  if (event.attempt_count >= maxAttempts) {
    return { status: "FAILED", next_attempt_at: null, last_error_category: "ATTEMPTS_EXHAUSTED" };
  }
  const delayMs = domainEventRetryDelaySeconds(event.attempt_count) * 1000;
  return {
    status: "FAILED",
    next_attempt_at: new Date(options.now + delayMs).toISOString(),
    last_error_category: category,
  };
}

export function isRetryableCommunicationFailure(category: string) {
  return ["PROVIDER_ERROR", "RATE_LIMITED", "INTERNAL_ERROR"].includes(category);
}

export function isPermanentCommunicationFailure(category: string) {
  return ["INVALID_DATA", "AUTH_ERROR", "CONFIG_ERROR", "PERMANENT_FAILURE"].includes(category);
}

/** Build deterministic job idempotency key (no secrets). */
export function communicationJobIdempotencyKey(input: {
  domainEventId: string;
  ruleId: string;
  channel: AdmissionCommunicationChannel;
  recipientKey: string;
}) {
  return `${input.domainEventId}:${input.ruleId}:${input.channel}:${input.recipientKey}`;
}

export function safeCommunicationErrorMessage(message: string) {
  return String(message ?? "")
    .replace(/token|secret|password|api[_-]?key|bearer\s+\S+/gi, "[redacted]")
    .slice(0, 500);
}

/** Domain-event outbox error text (URL + secret redaction, bounded). */
export function safeDomainEventErrorMessage(message: string) {
  return safeIntakeErrorMessage(message);
}

export const ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST = [
  "lead_name",
  "applicant_name",
  "programme_name",
  "intake_name",
  "cycle_name",
  "application_number",
  "offer_number",
  "admission_number",
  "interview_at",
  "assessment_at",
  "counsellor_name",
  "institution_name",
  "status",
  "event_type",
] as const;
export type AdmissionTemplateVariable = (typeof ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST)[number];

const TEMPLATE_VAR_SET = new Set<string>(ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST);

/** Substitute `{{var}}` tokens; unknown keys are left unchanged (no eval). */
export function renderTemplate(text: string, vars: Record<string, string | null | undefined>) {
  return String(text ?? "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    if (!TEMPLATE_VAR_SET.has(key)) return match;
    const value = vars[key];
    return value == null ? "" : String(value);
  });
}
