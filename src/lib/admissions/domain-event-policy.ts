/**
 * Admissions communications + domain-event policy (pure).
 * Mirrors SQL contracts in admissions communications migrations.
 */
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

export const ADMISSION_DOMAIN_EVENT_TYPES = [
  "LEAD_CREATED",
  "LEAD_ASSIGNED",
  "LEAD_REASSIGNED",
  "LEAD_QUALIFIED",
  "LEAD_CONVERTED",
  "APPLICATION_CREATED",
  "APPLICATION_INVITED",
  "APPLICATION_STARTED",
  "APPLICATION_SUBMITTED",
  "APPLICATION_DOCUMENTS_REQUIRED",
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
  "COUNSELLOR_DISCUSSION_SCHEDULED",
  "COUNSELLOR_DISCUSSION_RESCHEDULED",
  "FEE_DISCUSSION_SCHEDULED",
  "FEE_DISCUSSION_RESCHEDULED",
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
  "ADMISSION_COUNSELLOR_DISCUSSION",
  "ADMISSION_FEE_DISCUSSION",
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
  return [
    "INVALID_DATA",
    "AUTH_ERROR",
    "CONFIG_ERROR",
    "PERMANENT_FAILURE",
    "CHANNEL_DISABLED",
    "LIVE_KILL_SWITCH",
    "CONSENT_REQUIRED",
    "CONSENT_DENIED",
    "OPTED_OUT",
    "QA_DIAGNOSTIC_ONLY_BLOCKED",
  ].includes(category);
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
  return String(message ?? "")
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/(access_token|token|secret|password|api[_-]?key|key)\s*[=:]\s*\S+/gi, "$1=[redacted]")
    .replace(/\b(sbp_|EAA)[A-Za-z0-9_-]+/g, "[redacted]")
    .slice(0, 240);
}

export const ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST = [
  "lead_name",
  "applicant_name",
  "programme_name",
  "awarding_university_name",
  "awarding_university_code",
  "intake_name",
  "cycle_name",
  "application_number",
  "offer_number",
  "admission_number",
  "interview_at",
  "interview_date",
  "interview_time",
  "interview_timezone",
  "interview_mode",
  "interview_access",
  "assessment_at",
  "assessment_name",
  "assessment_url",
  "meeting_link",
  "missing_documents",
  "documents_url",
  "document_name",
  "rejection_reason",
  "counsellor_name",
  "institution_name",
  "status",
  "event_type",
  "support_email",
  "fee_deadline",
  "support_phone",
  "class_schedule",
  "event_date",
  "event_time",
  "event_location",
] as const;
export type AdmissionTemplateVariable = (typeof ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST)[number];

const TEMPLATE_VAR_SET = new Set<string>(ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST);
const TEMPLATE_TOKEN_PATTERN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** Substitute `{{var}}` tokens; unknown keys are left unchanged (no eval). */
export function renderTemplate(text: string, vars: Record<string, string | null | undefined>) {
  return String(text ?? "").replace(TEMPLATE_TOKEN_PATTERN, (match, key: string) => {
    if (!TEMPLATE_VAR_SET.has(key)) return match;
    const value = vars[key];
    return value == null ? "" : String(value);
  });
}

export function escapeHtml(value: string) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * HTML variant of `renderTemplate`: the template markup is trusted (authored
 * by Admissions managers) and kept as-is; substituted values are escaped once.
 */
export function renderTemplateHtml(html: string, vars: Record<string, string | null | undefined>) {
  return String(html ?? "").replace(TEMPLATE_TOKEN_PATTERN, (match, key: string) => {
    if (!TEMPLATE_VAR_SET.has(key)) return match;
    const value = vars[key];
    return value == null ? "" : escapeHtml(String(value));
  });
}

/**
 * Plain-text body wrapped as HTML when a template has no HTML body.
 * Escapes once; blank lines become paragraphs; single newlines become <br />.
 */
export function plainTextToHtmlTemplate(text: string) {
  const escaped = escapeHtml(String(text ?? ""));
  const blocks = escaped.split(/\r?\n(?:[ \t]*\r?\n)+/);
  if (blocks.length <= 1) {
    return `<p>${escaped.replace(/\r?\n/g, "<br />")}</p>`;
  }
  return blocks
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${block.replace(/\r?\n/g, "<br />")}</p>`)
    .join("");
}

function templateTokens(texts: Array<string | null | undefined>) {
  const keys = new Set<string>();
  for (const text of texts) {
    for (const match of String(text ?? "").matchAll(TEMPLATE_TOKEN_PATTERN)) {
      keys.add(match[1]);
    }
  }
  return [...keys];
}

/** `{{tokens}}` that are not in the variable allowlist (rejected at template save). */
export function findUnknownTemplateVariables(texts: Array<string | null | undefined>) {
  return templateTokens(texts).filter((key) => !TEMPLATE_VAR_SET.has(key)).sort();
}

/** Allowlisted variables referenced by a template that have no value for this job. */
export function findUnresolvedTemplateVariables(
  texts: Array<string | null | undefined>,
  vars: Record<string, string | null | undefined>,
) {
  return templateTokens(texts)
    .filter((key) => TEMPLATE_VAR_SET.has(key))
    .filter((key) => {
      const value = vars[key];
      return value == null || String(value).trim() === "";
    })
    .sort();
}

export function formatTemplateDateTime(iso: string | null | undefined, timeZone?: string | null) {
  if (!iso) return null;
  const formatted = formatDisplayDateTime(iso, {
    timeZone: timeZone || "Asia/Kolkata",
    fallbackTimeZone: "UTC",
    fallback: "",
  });
  return formatted || null;
}

export const ADMISSION_COMMUNICATION_EMAIL_MAX_LENGTH = 254;

export function isValidCommunicationEmail(value: string) {
  const email = String(value ?? "").trim();
  if (!email || email.length > ADMISSION_COMMUNICATION_EMAIL_MAX_LENGTH) return false;
  if (/[\s<>"',;:()[\]\\]/.test(email)) return false;
  return /^[^@]+@[^@]+\.[^@]+$/.test(email);
}

/**
 * Rule condition keys that configure the rule (recipient, reminder timing)
 * rather than filter events. They are never compared against the payload.
 */
export const ADMISSION_RULE_CONFIG_CONDITION_KEYS = [
  "custom_email",
  "reminder_kind",
  "reminder_offset_minutes",
  /** Stable install key for default automation rules (ignored during matching). */
  "default_rule_key",
] as const;
const CONFIG_CONDITION_KEY_SET = new Set<string>(ADMISSION_RULE_CONFIG_CONDITION_KEYS);

export const ADMISSION_REMINDER_KINDS = [
  "FOLLOW_UP",
  "ASSESSMENT",
  "INTERVIEW",
  "OFFER_EXPIRY",
  "COUNSELLING",
  "FEE_DISCUSSION",
] as const;
export type AdmissionReminderKind = (typeof ADMISSION_REMINDER_KINDS)[number];

/** Upper bound matches the rule delay ceiling (7 days). */
export const ADMISSION_REMINDER_MAX_OFFSET_MINUTES = 10080;

export type AdmissionReminderRuleConfig = { kind: AdmissionReminderKind; offsetMinutes: number };

/** Reads reminder timing from a REMINDER_DUE rule; `null` when not configured. */
export function reminderRuleConfig(
  conditions: Record<string, unknown> | null | undefined,
): AdmissionReminderRuleConfig | null {
  const kind = conditions?.reminder_kind;
  const offset = conditions?.reminder_offset_minutes;
  if (typeof kind !== "string" || !(ADMISSION_REMINDER_KINDS as readonly string[]).includes(kind)) {
    return null;
  }
  if (typeof offset !== "number" || !Number.isInteger(offset)) return null;
  if (offset < 0 || offset > ADMISSION_REMINDER_MAX_OFFSET_MINUTES) return null;
  return { kind: kind as AdmissionReminderKind, offsetMinutes: offset };
}

export type RuleConditionsValidation =
  | { ok: true; conditions: Record<string, unknown> }
  | { ok: false; field: string; message: string };

/**
 * Validates recipient + reminder configuration stored in rule conditions and
 * drops configuration keys that do not apply to the rule.
 */
export function normalizeAutomationRuleConditions(input: {
  eventType: string;
  channel: string;
  recipientType: string;
  conditions: Record<string, unknown> | null | undefined;
}): RuleConditionsValidation {
  const conditions: Record<string, unknown> = { ...(input.conditions ?? {}) };

  if (input.recipientType === "CUSTOM_EMAIL") {
    if (input.channel !== "EMAIL") {
      return { ok: false, field: "channel", message: "Custom email recipients require the email channel." };
    }
    const email = typeof conditions.custom_email === "string" ? conditions.custom_email.trim() : "";
    if (!isValidCommunicationEmail(email)) {
      return { ok: false, field: "customEmail", message: "Enter a valid recipient email." };
    }
    conditions.custom_email = email.toLowerCase();
  } else {
    delete conditions.custom_email;
  }

  if (input.recipientType === "ASSIGNED_COUNSELLOR" && input.channel !== "EMAIL") {
    return { ok: false, field: "channel", message: "Counsellor notifications are email only." };
  }

  if (input.eventType === "REMINDER_DUE") {
    if (!reminderRuleConfig(conditions)) {
      return {
        ok: false,
        field: "reminderKind",
        message: `Reminder rules need a reminder type and a lead time between 0 and ${ADMISSION_REMINDER_MAX_OFFSET_MINUTES} minutes.`,
      };
    }
  } else {
    delete conditions.reminder_kind;
    delete conditions.reminder_offset_minutes;
  }

  return { ok: true, conditions };
}

export function automationConditionsMatch(
  conditions: Record<string, unknown> | null | undefined,
  event: { aggregate_type: string; payload: Record<string, unknown> | null | undefined },
) {
  const payload = event.payload ?? {};
  for (const [key, expected] of Object.entries(conditions ?? {})) {
    if (CONFIG_CONDITION_KEY_SET.has(key)) continue;
    if (key === "aggregate_type") {
      if (event.aggregate_type !== expected) return false;
      continue;
    }
    if (payload[key] !== expected) return false;
  }
  return true;
}
