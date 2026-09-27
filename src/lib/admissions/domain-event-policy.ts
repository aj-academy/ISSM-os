/**
 * Admissions domain event outbox policy (pure). Mirrors the SQL contract in
 * public.admissions_claim_domain_events / _complete_ / _fail_:
 *
 *   PENDING → PROCESSING (claim_token) → PROCESSED | SKIPPED
 *                                     → FAILED + next_attempt_at  (retry scheduled)
 *                                     → FAILED, next_attempt_at null (terminal)
 *
 * No consumer exists yet; communications are a later phase.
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
] as const;
export type AdmissionDomainEventType = (typeof ADMISSION_DOMAIN_EVENT_TYPES)[number];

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
export type AdmissionDomainEventErrorCategory = (typeof ADMISSION_DOMAIN_EVENT_ERROR_CATEGORIES)[number];

export const ADMISSION_DOMAIN_EVENT_MAX_ATTEMPTS = 8;
export const ADMISSION_DOMAIN_EVENT_STALE_SECONDS = 600;
export const ADMISSION_DOMAIN_EVENT_BASE_DELAY_SECONDS = 60;
export const ADMISSION_DOMAIN_EVENT_MAX_DELAY_SECONDS = 3600;

/** Delay before the next attempt after `attemptCount` attempts (60s · 2^(n-1), max 1h). */
export function domainEventRetryDelaySeconds(attemptCount: number) {
  const exponent = Math.max(attemptCount - 1, 0);
  return Math.min(ADMISSION_DOMAIN_EVENT_BASE_DELAY_SECONDS * 2 ** exponent, ADMISSION_DOMAIN_EVENT_MAX_DELAY_SECONDS);
}

export type DomainEventRetryState = {
  status: AdmissionDomainEventStatus;
  attempt_count: number;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
};

/** Mirrors the claim predicate: is this event claimable right now? */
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

/** Mirrors admissions_fail_domain_event: next state after a failed attempt. */
export function domainEventFailureOutcome(
  event: { attempt_count: number },
  failure: { retryable: boolean; category: AdmissionDomainEventErrorCategory },
  options: { now: number; maxAttempts?: number },
): { status: "FAILED"; next_attempt_at: string | null; last_error_category: AdmissionDomainEventErrorCategory } {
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

/** Error text persisted on an outbox row: redacted and bounded. */
export function safeDomainEventErrorMessage(message: string) {
  return safeIntakeErrorMessage(message).slice(0, 500);
}
