/**
 * Intake receipt state + retry policy (pure; shared by the intake engine,
 * provider processors, the retry worker, and the Intake Monitor UI).
 *
 * Canonical receipt states (SQL check constraint mirrors ADMISSION_INTAKE_RESULTS):
 *   RECEIVED, PROCESSING                      — in flight
 *   CREATED, DUPLICATE, AMBIGUOUS_DUPLICATE,
 *   TEST_EVENT, SUCCESS_BATCH (legacy)        — terminal
 *   INVALID                                   — invalid data (terminal) or missing
 *                                               configuration (operator retry)
 *   FAILED                                    — temporary internal error
 *   PROVIDER_ERROR, RATE_LIMITED              — temporary provider failure
 *   AUTH_ERROR, PERMANENT_FAILURE             — operator action required
 *
 * Automatic retry (worker / provider redelivery): RECEIVED, FAILED,
 *                PROVIDER_ERROR, RATE_LIMITED, stale PROCESSING — bounded by
 *                ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS.
 * Operator-only: AUTH_ERROR, PERMANENT_FAILURE, INVALID caused by missing
 *                configuration (unknown programme / offering mapping).
 * Never retried: INVALID data, DUPLICATE, AMBIGUOUS_DUPLICATE (manual review),
 *                CREATED, TEST_EVENT. Signature / key failures are rejected
 *                before a receipt exists and are therefore never retried.
 */

import type {
  AdmissionIntakeErrorCategory,
  AdmissionIntakeResultCode,
} from "@/types/admissions";

/** Automatic attempts per receipt before it becomes PERMANENT_FAILURE. */
export const ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS = 5;
/** A PROCESSING receipt older than this is considered abandoned (crash). */
export const ADMISSION_INTAKE_PROCESSING_STALE_SECONDS = 600;
/** Outbound provider request timeout. */
export const ADMISSION_INTAKE_PROVIDER_TIMEOUT_MS = 10_000;

export const ADMISSION_INTAKE_TERMINAL_RESULTS = [
  "CREATED",
  "DUPLICATE",
  "AMBIGUOUS_DUPLICATE",
  "TEST_EVENT",
  "SUCCESS_BATCH",
] as const satisfies readonly AdmissionIntakeResultCode[];

export const ADMISSION_INTAKE_AUTO_RETRY_RESULTS = [
  "FAILED",
  "PROVIDER_ERROR",
  "RATE_LIMITED",
] as const satisfies readonly AdmissionIntakeResultCode[];

/** INVALID reasons that an operator can repair through configuration. */
export const ADMISSION_INTAKE_CONFIG_REPAIRABLE_REASONS = [
  "UNKNOWN_PROGRAMME",
  "UNKNOWN_OFFERING",
] as const;

/** Intake Monitor summary cards — one per canonical state (receipts, not leads). */
export const ADMISSION_INTAKE_MONITOR_STATES: ReadonlyArray<{
  label: string;
  results: readonly AdmissionIntakeResultCode[];
}> = [
  { label: "Received", results: ["RECEIVED"] },
  { label: "Processing", results: ["PROCESSING"] },
  { label: "Created", results: ["CREATED", "SUCCESS_BATCH"] },
  { label: "Duplicate", results: ["DUPLICATE"] },
  { label: "Needs Review", results: ["AMBIGUOUS_DUPLICATE"] },
  { label: "Invalid", results: ["INVALID"] },
  { label: "Temporary Failure", results: ["FAILED"] },
  { label: "Provider Error", results: ["PROVIDER_ERROR"] },
  { label: "Rate Limited", results: ["RATE_LIMITED"] },
  { label: "Auth Error", results: ["AUTH_ERROR"] },
  { label: "Permanent Failure", results: ["PERMANENT_FAILURE"] },
  { label: "Test Event", results: ["TEST_EVENT"] },
];

export type AdmissionIntakeProviderFailure = {
  result: "PROVIDER_ERROR" | "RATE_LIMITED" | "AUTH_ERROR" | "PERMANENT_FAILURE";
  category: AdmissionIntakeErrorCategory;
  reason: string;
};

export function isTerminalIntakeResult(result: string) {
  return (ADMISSION_INTAKE_TERMINAL_RESULTS as readonly string[]).includes(result);
}

export function isAutoRetryableIntakeResult(result: string) {
  return (ADMISSION_INTAKE_AUTO_RETRY_RESULTS as readonly string[]).includes(result);
}

export function isConfigRepairableReason(reason: string | null | undefined) {
  return (ADMISSION_INTAKE_CONFIG_REPAIRABLE_REASONS as readonly string[]).includes(reason ?? "");
}

/** Whether a finalized outcome may be retried at all (automatically or manually). */
export function isRetryEligibleOutcome(
  result: AdmissionIntakeResultCode,
  reason: string | null | undefined,
) {
  switch (result) {
    case "FAILED":
    case "PROVIDER_ERROR":
    case "RATE_LIMITED":
    case "AUTH_ERROR":
    case "PERMANENT_FAILURE":
      return true;
    case "INVALID":
      return isConfigRepairableReason(reason);
    default:
      return false;
  }
}

export function categoryForIntakeResult(
  result: AdmissionIntakeResultCode,
): AdmissionIntakeErrorCategory | null {
  switch (result) {
    case "CREATED":
      return "SUCCESS";
    case "DUPLICATE":
    case "AMBIGUOUS_DUPLICATE":
      return "DUPLICATE";
    case "INVALID":
      return "INVALID_DATA";
    case "FAILED":
      return "INTERNAL_ERROR";
    case "PROVIDER_ERROR":
      return "PROVIDER_ERROR";
    case "AUTH_ERROR":
      return "AUTH_ERROR";
    case "RATE_LIMITED":
      return "RATE_LIMITED";
    case "PERMANENT_FAILURE":
      return "PERMANENT_FAILURE";
    case "TEST_EVENT":
      return "TEST_EVENT";
    default:
      return null;
  }
}

export type IntakeReceiptDisposition = "REPLAY" | "CLAIMABLE" | "IN_FLIGHT" | "EXHAUSTED";

/**
 * Mirrors public.admissions_intake_claim_receipt so callers can explain why a
 * claim did not succeed (and tests can exercise the policy without a DB).
 */
export function describeIntakeReceiptDisposition(
  receipt: {
    result: string;
    retry_eligible: boolean;
    attempt_number: number;
    last_attempt_at: string | null;
  },
  options: {
    manual: boolean;
    now?: number;
    maxAttempts?: number;
    staleSeconds?: number;
  },
): IntakeReceiptDisposition {
  const now = options.now ?? Date.now();
  const maxAttempts = options.maxAttempts ?? ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS;
  const staleMs = (options.staleSeconds ?? ADMISSION_INTAKE_PROCESSING_STALE_SECONDS) * 1000;

  if (receipt.result === "PROCESSING") {
    const last = receipt.last_attempt_at ? Date.parse(receipt.last_attempt_at) : Number.NaN;
    const stale = Number.isFinite(last) && now - last > staleMs;
    if (!stale) return "IN_FLIGHT";
    if (!options.manual && receipt.attempt_number >= maxAttempts) return "EXHAUSTED";
    return "CLAIMABLE";
  }
  if (receipt.result === "RECEIVED") return "CLAIMABLE";
  if (!receipt.retry_eligible || isTerminalIntakeResult(receipt.result)) return "REPLAY";
  if (options.manual) return "CLAIMABLE";
  if (!isAutoRetryableIntakeResult(receipt.result)) return "REPLAY";
  if (receipt.attempt_number >= maxAttempts) return "EXHAUSTED";
  return "CLAIMABLE";
}

export function classifyProviderHttpFailure(status: number, reason?: string): AdmissionIntakeProviderFailure {
  const suffix = reason ? `: ${reason}` : "";
  if (status === 429) {
    return { result: "RATE_LIMITED", category: "RATE_LIMITED", reason: `HTTP_429${suffix}` };
  }
  if (status === 401 || status === 403) {
    return { result: "AUTH_ERROR", category: "AUTH_ERROR", reason: `HTTP_${status}${suffix}` };
  }
  if (status === 408 || status >= 500) {
    return { result: "PROVIDER_ERROR", category: "PROVIDER_ERROR", reason: `HTTP_${status}${suffix}` };
  }
  return {
    result: "PERMANENT_FAILURE",
    category: "PERMANENT_FAILURE",
    reason: `HTTP_${status}${suffix}`,
  };
}

export function classifyProviderNetworkFailure(error: unknown): AdmissionIntakeProviderFailure {
  const name = error instanceof Error ? error.name : "";
  const timedOut = name === "AbortError" || name === "TimeoutError";
  return {
    result: "PROVIDER_ERROR",
    category: "PROVIDER_ERROR",
    reason: timedOut ? "PROVIDER_TIMEOUT" : "PROVIDER_NETWORK_ERROR",
  };
}

/** Redacts credentials / query strings and bounds length for safe persistence. */
export function safeIntakeErrorMessage(message: string) {
  return message
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/(access_token|token|secret|password|api[_-]?key|key)\s*[=:]\s*\S+/gi, "$1=[redacted]")
    .replace(/\b(sb_secret_|sbp_|EAA)[A-Za-z0-9_-]+/g, "[redacted]")
    .slice(0, 240);
}
