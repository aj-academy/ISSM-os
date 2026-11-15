/**
 * WhatsApp operations policy (W6) — pure helpers. No Meta calls.
 */
import { ADMISSION_COMMUNICATION_MAX_ATTEMPTS } from "@/lib/admissions/domain-event-policy";

/** Permanent categories — staff retry must be refused (not auto-retried forever). */
export const WHATSAPP_PERMANENT_ERROR_CATEGORIES = [
  "AUTH_ERROR",
  "INVALID_DATA",
  "INVALID_TEMPLATE",
  "INVALID_RECIPIENT",
  "INVALID_MEDIA",
  "OPTED_OUT",
  "CONSENT_DENIED",
  "CONSENT_REQUIRED",
  "LIVE_KILL_SWITCH",
  "CHANNEL_DISABLED",
  "CONFIG_ERROR",
  "TEMPLATE_REQUIRED",
  "SESSION_WINDOW_CLOSED",
  "QA_DIAGNOSTIC_ONLY_BLOCKED",
] as const;

export type WhatsAppPermanentErrorCategory =
  (typeof WHATSAPP_PERMANENT_ERROR_CATEGORIES)[number];

/** Stuck PROCESSING older than this is eligible for ops attention (seconds). */
export const WHATSAPP_STUCK_PROCESSING_SECONDS = 600;

/** Webhook FAILED/PENDING older than this is a backlog (seconds). */
export const WHATSAPP_WEBHOOK_BACKLOG_SECONDS = 900;

/** Failure threshold for ops alert within rolling window. */
export const WHATSAPP_FAILURE_ALERT_THRESHOLD = 5;
export const WHATSAPP_FAILURE_ALERT_WINDOW_HOURS = 24;

export function isWhatsAppPermanentFailureCategory(
  category: string | null | undefined,
): boolean {
  const value = String(category ?? "").trim().toUpperCase();
  return (WHATSAPP_PERMANENT_ERROR_CATEGORIES as readonly string[]).includes(value);
}

export function sanitizeWhatsAppProviderErrorCode(
  code: number | string | null | undefined,
): string | null {
  if (code === null || code === undefined || code === "") return null;
  const asNum = typeof code === "number" ? code : Number(String(code).trim());
  if (Number.isFinite(asNum) && asNum >= 0 && asNum <= 999_999_999) {
    return String(Math.trunc(asNum));
  }
  // Non-numeric codes: keep short alphanumeric token only
  const cleaned = String(code)
    .trim()
    .replace(/[^a-zA-Z0-9_\-.]/g, "")
    .slice(0, 32);
  return cleaned || null;
}

export function sanitizeWhatsAppOpsErrorMessage(
  message: string | null | undefined,
): string | null {
  if (!message) return null;
  return String(message)
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(/access_token=[^&\s]+/gi, "access_token=[REDACTED]")
    .replace(/EAA[A-Za-z0-9]+/g, "[REDACTED_TOKEN]")
    .slice(0, 500);
}

/**
 * Staff-initiated WhatsApp retry eligibility (before live gate recheck).
 */
export function evaluateWhatsAppStaffRetryEligibility(input: {
  status: string;
  attemptCount: number;
  lastErrorCategory?: string | null;
  isDiagnostic?: boolean;
  maxAttempts?: number;
}): { eligible: boolean; reason: string | null } {
  if (input.isDiagnostic) {
    return { eligible: false, reason: "Diagnostic jobs cannot be retried." };
  }
  if (!["FAILED", "CANCELLED"].includes(input.status)) {
    return { eligible: false, reason: "Only failed or cancelled jobs can be retried." };
  }
  if (isWhatsAppPermanentFailureCategory(input.lastErrorCategory)) {
    return {
      eligible: false,
      reason: `Permanent failure category ${input.lastErrorCategory} cannot be retried.`,
    };
  }
  const max = input.maxAttempts ?? ADMISSION_COMMUNICATION_MAX_ATTEMPTS;
  if (input.attemptCount >= max && input.status === "FAILED") {
    return {
      eligible: false,
      reason: `Maximum attempts (${max}) reached. Create a new message if appropriate.`,
    };
  }
  return { eligible: true, reason: null };
}

export function isWhatsAppJobStuck(input: {
  status: string;
  updatedAt: string | null;
  now?: Date;
  stuckSeconds?: number;
}): boolean {
  if (input.status !== "PROCESSING") return false;
  if (!input.updatedAt) return true;
  const updated = Date.parse(input.updatedAt);
  if (!Number.isFinite(updated)) return true;
  const threshold =
    (input.stuckSeconds ?? WHATSAPP_STUCK_PROCESSING_SECONDS) * 1000;
  return (input.now ?? new Date()).getTime() - updated >= threshold;
}

export function isWhatsAppWebhookBacklogged(input: {
  processStatus: string;
  receivedAt: string;
  now?: Date;
  backlogSeconds?: number;
}): boolean {
  if (!["PENDING", "FAILED"].includes(input.processStatus)) return false;
  const received = Date.parse(input.receivedAt);
  if (!Number.isFinite(received)) return true;
  const threshold =
    (input.backlogSeconds ?? WHATSAPP_WEBHOOK_BACKLOG_SECONDS) * 1000;
  return (input.now ?? new Date()).getTime() - received >= threshold;
}

/**
 * Redact inbound message bodies from a Meta webhook JSON for safe persistence/replay.
 * Keeps ids/statuses needed for reprocessing; strips free-text and media captions.
 */
export function sanitizeWhatsAppWebhookEnvelopeForPersistence(
  payload: unknown,
): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  try {
    const clone = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
    const entry = Array.isArray(clone.entry) ? clone.entry : [];
    for (const e of entry) {
      if (!e || typeof e !== "object") continue;
      const changes = Array.isArray((e as { changes?: unknown }).changes)
        ? (e as { changes: unknown[] }).changes
        : [];
      for (const change of changes) {
        if (!change || typeof change !== "object") continue;
        const value = (change as { value?: Record<string, unknown> }).value;
        if (!value || typeof value !== "object") continue;
        if (Array.isArray(value.messages)) {
          value.messages = value.messages.map((msg) => {
            if (!msg || typeof msg !== "object") return msg;
            const m = { ...(msg as Record<string, unknown>) };
            if (m.text && typeof m.text === "object") {
              m.text = { body: "[REDACTED]" };
            }
            if (m.button && typeof m.button === "object") {
              m.button = { ...(m.button as object), text: "[REDACTED]" };
            }
            if (m.interactive && typeof m.interactive === "object") {
              m.interactive = { type: (m.interactive as { type?: string }).type ?? "unknown" };
            }
            if (m.image && typeof m.image === "object") {
              m.image = { id: (m.image as { id?: string }).id ?? null, caption: null };
            }
            if (m.document && typeof m.document === "object") {
              m.document = {
                id: (m.document as { id?: string }).id ?? null,
                filename: null,
                caption: null,
              };
            }
            return m;
          });
        }
        // statuses keep provider ids/errors (already sanitized by Meta structure)
      }
    }
    const json = JSON.stringify(clone);
    if (json.length > 32_000) {
      return { truncated: true, note: "Envelope exceeded safe persistence size." };
    }
    return clone;
  } catch {
    return null;
  }
}

export type WhatsAppOpsDeliveryBucket =
  | "pending"
  | "processing"
  | "provider_accepted"
  | "delivered"
  | "read"
  | "failed"
  | "cancelled"
  | "skipped"
  | "retry_eligible"
  | "stuck";

export type WhatsAppOpsMetricsView = {
  pending: number;
  processing: number;
  providerAccepted: number;
  delivered: number;
  read: number;
  failed: number;
  cancelled: number;
  retryEligible: number;
  stuck: number;
  webhookFailed: number;
  webhookPending: number;
  webhookBacklog: number;
  disabledJourneys: number;
  enabledJourneys: number;
  liveEnabled: boolean;
  channelEnabled: boolean;
  lastWebhookAt: string | null;
  windowHours: number;
};

export type WhatsAppOpsJobView = {
  id: string;
  status: string;
  channel: string;
  trigger_source: string;
  recipient_type: string;
  recipient_address_redacted: string | null;
  attempt_count: number;
  last_error_category: string | null;
  last_error_message: string | null;
  provider_message_id: string | null;
  created_at: string;
  updated_at: string;
  scheduled_for: string | null;
  bucket: WhatsAppOpsDeliveryBucket;
  retryEligible: boolean;
  retryBlockReason: string | null;
  stuck: boolean;
};

export type WhatsAppOpsWebhookView = {
  id: string;
  event_key: string;
  process_status: string;
  received_at: string;
  processed_at: string | null;
  error_summary: string | null;
  inbound_count: number;
  status_count: number;
  backlogged: boolean;
  hasSanitizedEnvelope: boolean;
  replay_count: number;
  acknowledged_at: string | null;
};

export type WhatsAppOpsAlertView = {
  alertKey: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  title: string;
  summary: string;
  metricValue: number | null;
  persistent: boolean;
  acknowledgedAt: string | null;
};

export type WhatsAppOpsDashboardView = {
  metrics: WhatsAppOpsMetricsView;
  jobs: WhatsAppOpsJobView[];
  webhooks: WhatsAppOpsWebhookView[];
  alerts: WhatsAppOpsAlertView[];
  configIssues: string[];
};

export function classifyWhatsAppJobDeliveryBucket(input: {
  status: string;
  providerMessageId?: string | null;
  attemptCount: number;
  lastErrorCategory?: string | null;
  updatedAt?: string | null;
  now?: Date;
}): WhatsAppOpsDeliveryBucket {
  const status = String(input.status).toUpperCase();
  if (status === "PENDING") return "pending";
  if (status === "PROCESSING") {
    return isWhatsAppJobStuck({
      status,
      updatedAt: input.updatedAt ?? null,
      now: input.now,
    })
      ? "stuck"
      : "processing";
  }
  if (status === "FAILED") {
    const retry = evaluateWhatsAppStaffRetryEligibility({
      status,
      attemptCount: input.attemptCount,
      lastErrorCategory: input.lastErrorCategory,
    });
    return retry.eligible ? "retry_eligible" : "failed";
  }
  if (status === "CANCELLED") return "cancelled";
  if (status === "SKIPPED") return "skipped";
  if (status === "READ") return "read";
  if (status === "DELIVERED") return "delivered";
  if (status === "SENT") {
    // Provider-accepted (API accepted) — not mailbox/device delivery proof.
    return "provider_accepted";
  }
  return "pending";
}
