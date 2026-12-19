/**
 * Pure WhatsApp send-gate policy (no I/O).
 * Used by the Cloud API adapter, worker, diagnostics, and unit tests.
 */

/** Meta Graph versions documented as current for Cloud API messaging (Nov 2026). */
export const WHATSAPP_GRAPH_API_VERSION_DEFAULT = "v26.0";

/** Latest Graph API version per Meta changelog at plan time — prefer explicit pin via config. */
export const WHATSAPP_GRAPH_API_VERSION_LATEST_DOCUMENTED = "v27.0";

/** Retired pin previously hard-coded in the adapter (past Available Until 2026-05-21). */
export const WHATSAPP_GRAPH_API_VERSION_LEGACY = "v19.0";

/** Default outbound Meta request timeout. */
export const WHATSAPP_GRAPH_REQUEST_TIMEOUT_MS = 20_000;

/** Default institution outbound rate limit (queued/sent WhatsApp jobs per rolling hour). */
export const WHATSAPP_DEFAULT_RATE_LIMIT_PER_HOUR = 60;

/** Customer-service window length after last inbound user message (Meta policy). */
export const WHATSAPP_CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const WHATSAPP_CONSENT_STATUSES = [
  "UNKNOWN",
  "GRANTED",
  "DENIED",
  "OPTED_OUT",
] as const;
export type WhatsAppConsentStatus = (typeof WHATSAPP_CONSENT_STATUSES)[number];

export const WHATSAPP_CONSENT_SOURCES = [
  "STAFF",
  "WEB_FORM",
  "IMPORT",
  "INBOUND_OPT_IN",
  "KEYWORD_OPT_OUT",
  "META_USER_PREFERENCE",
  "SYSTEM",
] as const;
export type WhatsAppConsentSource = (typeof WHATSAPP_CONSENT_SOURCES)[number];

export const WHATSAPP_SESSION_MEDIA_TYPES = ["image", "document", "audio", "video"] as const;
export type WhatsAppSessionMediaType = (typeof WHATSAPP_SESSION_MEDIA_TYPES)[number];

export type WhatsAppSendGateReason =
  | "CHANNEL_DISABLED"
  | "LIVE_KILL_SWITCH"
  | "CONSENT_REQUIRED"
  | "OPTED_OUT"
  | "CONSENT_DENIED"
  | "MARKETING_CONSENT_REQUIRED"
  | "CONFIG_ERROR"
  | "INVALID_RECIPIENT"
  | "RATE_LIMITED"
  | "SESSION_WINDOW_CLOSED"
  | "TEMPLATE_REQUIRED"
  | "INVALID_TEMPLATE"
  | "TEMPLATE_NOT_APPROVED"
  | "INVALID_MEDIA"
  | "TEST_SCOPE_BLOCKED";

export type WhatsAppSendGateResult =
  | { allowed: true }
  | { allowed: false; reason: WhatsAppSendGateReason; message: string; retryable: false };

export type WhatsAppChannelSecurityConfig = {
  phoneNumberId: string | null;
  wabaId: string | null;
  graphApiVersion: string;
  /** Institution kill switch — must be true for any live Meta send. Defaults false. */
  liveEnabled: boolean;
  /** Rolling-hour outbound cap. */
  rateLimitPerHour: number;
};

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
    if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  }
  return fallback;
}

function asPositiveInt(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), 10_000);
}

/** Normalize institution WhatsApp channel.config JSON (never secrets). */
export function parseWhatsAppChannelSecurityConfig(
  config: Record<string, unknown> | null | undefined,
): WhatsAppChannelSecurityConfig {
  const raw = config && typeof config === "object" && !Array.isArray(config) ? config : {};
  const version =
    asNonEmptyString(raw.graph_api_version) ?? WHATSAPP_GRAPH_API_VERSION_DEFAULT;
  return {
    phoneNumberId: asNonEmptyString(raw.phone_number_id),
    wabaId: asNonEmptyString(raw.waba_id),
    graphApiVersion: version.startsWith("v") ? version : `v${version}`,
    // Fail closed: live sends require an explicit true.
    liveEnabled: asBoolean(raw.live_enabled, false),
    rateLimitPerHour: asPositiveInt(raw.rate_limit_per_hour, WHATSAPP_DEFAULT_RATE_LIMIT_PER_HOUR),
  };
}

export function buildWhatsAppMessagesUrl(phoneNumberId: string, graphApiVersion: string) {
  const version = graphApiVersion.startsWith("v") ? graphApiVersion : `v${graphApiVersion}`;
  return `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`;
}

/**
 * Validate and normalize an E.164 mobile for WhatsApp Cloud API.
 * Accepts +E.164 or digits-only international numbers (8–15 digits, no leading 0).
 * Returns digits-only (no +) for the Graph `to` field, or null when invalid.
 */
export function normalizeWhatsAppE164(raw: string | null | undefined): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (/[A-Za-z]/.test(value)) return null;
  const hasPlus = value.startsWith("+");
  const digits = value.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  if (digits.startsWith("0")) return null;
  // Require explicit + or already-looking international length (>=10) without trunk 0.
  if (!hasPlus && digits.length < 10) return null;
  return digits;
}

export function isValidWhatsAppE164(raw: string | null | undefined): boolean {
  return normalizeWhatsAppE164(raw) !== null;
}

export function isWhatsAppCustomerServiceWindowOpen(
  windowExpiresAt: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!windowExpiresAt) return false;
  const expires =
    windowExpiresAt instanceof Date ? windowExpiresAt : new Date(windowExpiresAt);
  if (Number.isNaN(expires.getTime())) return false;
  return expires.getTime() > now.getTime();
}

export function customerServiceWindowExpiresAt(
  lastInboundAt: string | Date,
): Date {
  const start = lastInboundAt instanceof Date ? lastInboundAt : new Date(lastInboundAt);
  return new Date(start.getTime() + WHATSAPP_CUSTOMER_SERVICE_WINDOW_MS);
}

export function isApprovedWhatsAppTemplateName(name: string | null | undefined): boolean {
  const value = String(name ?? "").trim();
  // Meta template names: lowercase letters, digits, underscores.
  return /^[a-z0-9_]{1,512}$/.test(value);
}

export function isSafeWhatsAppMediaLink(url: string | null | undefined): boolean {
  const value = String(url ?? "").trim();
  if (!value || value.length > 2000) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Hard gates evaluated immediately before any Meta send.
 * Service consent must be GRANTED for utility/auth; MARKETING also needs marketing consent.
 * OPTED_OUT / DENIED / UNKNOWN refuse. STOP blocks all categories.
 */
export function evaluateWhatsAppSendGate(input: {
  channelEnabled: boolean;
  liveEnabled: boolean;
  consentStatus: WhatsAppConsentStatus | null;
  hasAccessToken: boolean;
  hasPhoneNumberId: boolean;
  /** TEST scope work must not reach Meta, including diagnostic sends. */
  dataClass?: string | null;
  /**
   * Staff diagnostic only: allowlisted handset + explicit confirmSend audited at queue time.
   * Never set for student/lead/applicant sends. Still requires channel + live + config.
   */
  diagnosticExplicitConsent?: boolean;
  /** Meta template category when known. MARKETING requires separate marketing consent. */
  metaCategory?: string | null;
  /** Separate marketing consent status (defaults treated as UNKNOWN when null). */
  marketingConsentStatus?: WhatsAppConsentStatus | null;
  /** CRM/Meta lifecycle. Live template sends require APPROVED (never invent). */
  metaStatus?: string | null;
  /** When true, enforce metaStatus === APPROVED (template messages). */
  requireMetaApproved?: boolean;
}): WhatsAppSendGateResult {
  if (String(input.dataClass ?? "REAL").trim().toUpperCase() === "TEST") {
    return {
      allowed: false,
      reason: "TEST_SCOPE_BLOCKED",
      message: "TEST scope cannot send live WhatsApp messages.",
      retryable: false,
    };
  }
  if (!input.channelEnabled) {
    return {
      allowed: false,
      reason: "CHANNEL_DISABLED",
      message: "WhatsApp channel is disabled for this institution.",
      retryable: false,
    };
  }
  if (!input.liveEnabled) {
    return {
      allowed: false,
      reason: "LIVE_KILL_SWITCH",
      message: "WhatsApp live sending is switched off for this institution.",
      retryable: false,
    };
  }
  if (!input.hasAccessToken || !input.hasPhoneNumberId) {
    return {
      allowed: false,
      reason: "CONFIG_ERROR",
      message: "WhatsApp channel is not configured.",
      retryable: false,
    };
  }
  if (input.diagnosticExplicitConsent === true) {
    return { allowed: true };
  }
  if (input.consentStatus === "OPTED_OUT") {
    return {
      allowed: false,
      reason: "OPTED_OUT",
      message: "Recipient has opted out of WhatsApp messages.",
      retryable: false,
    };
  }
  if (input.consentStatus === "DENIED") {
    return {
      allowed: false,
      reason: "CONSENT_DENIED",
      message: "WhatsApp consent was denied for this recipient.",
      retryable: false,
    };
  }
  if (input.consentStatus !== "GRANTED") {
    return {
      allowed: false,
      reason: "CONSENT_REQUIRED",
      message: "Recorded WhatsApp consent is required before sending.",
      retryable: false,
    };
  }

  const metaCategory = String(input.metaCategory ?? "")
    .trim()
    .toUpperCase();
  if (metaCategory === "MARKETING") {
    if (input.marketingConsentStatus === "OPTED_OUT") {
      return {
        allowed: false,
        reason: "OPTED_OUT",
        message: "Recipient has opted out of WhatsApp marketing messages.",
        retryable: false,
      };
    }
    if (input.marketingConsentStatus === "DENIED") {
      return {
        allowed: false,
        reason: "CONSENT_DENIED",
        message: "WhatsApp marketing consent was denied for this recipient.",
        retryable: false,
      };
    }
    if (input.marketingConsentStatus !== "GRANTED") {
      return {
        allowed: false,
        reason: "MARKETING_CONSENT_REQUIRED",
        message: "Recorded WhatsApp marketing opt-in is required before sending marketing templates.",
        retryable: false,
      };
    }
  }

  if (input.requireMetaApproved) {
    const metaStatus = String(input.metaStatus ?? "")
      .trim()
      .toUpperCase();
    if (metaStatus !== "APPROVED") {
      return {
        allowed: false,
        reason: "TEMPLATE_NOT_APPROVED",
        message:
          "WhatsApp template is not Meta-approved in CRM. Draft, pending, rejected, or paused templates cannot be sent.",
        retryable: false,
      };
    }
  }

  return { allowed: true };
}

/** True when channel disable / kill switch should cancel queued WhatsApp jobs. */
export function shouldCancelPendingWhatsAppJobs(input: {
  previousEnabled: boolean;
  previousLiveEnabled: boolean;
  nextEnabled: boolean;
  nextLiveEnabled: boolean;
}) {
  const wasSendable = input.previousEnabled && input.previousLiveEnabled;
  const isSendable = input.nextEnabled && input.nextLiveEnabled;
  return wasSendable && !isSendable;
}

/**
 * Classify Meta Graph error payloads into retryable vs permanent categories.
 * Prefer Meta `error.code` when present; fall back to HTTP status.
 */
export function classifyWhatsAppProviderError(input: {
  httpStatus: number;
  code?: number | null;
  message?: string | null;
}): { retryable: boolean; category: string; message: string } {
  const code = typeof input.code === "number" ? input.code : null;
  const message = String(input.message ?? `HTTP ${input.httpStatus}`).slice(0, 500);

  // Common Meta throttling / transient codes
  if (code === 4 || code === 80007 || code === 130429 || input.httpStatus === 429) {
    return { retryable: true, category: "RATE_LIMITED", message };
  }
  if (code === 1 || code === 2 || input.httpStatus === 503 || input.httpStatus >= 500) {
    return { retryable: true, category: "PROVIDER_ERROR", message };
  }
  if (input.httpStatus === 401 || input.httpStatus === 403 || code === 190) {
    return { retryable: false, category: "AUTH_ERROR", message };
  }
  // Template / recipient / payload issues
  if (
    code === 132000 ||
    code === 132001 ||
    code === 132005 ||
    code === 132012 ||
    code === 132015 ||
    code === 132016 ||
    code === 131026 ||
    code === 131047 ||
    code === 131051
  ) {
    return { retryable: false, category: "INVALID_DATA", message };
  }
  if (input.httpStatus >= 400 && input.httpStatus < 500) {
    return { retryable: false, category: "INVALID_DATA", message };
  }
  return { retryable: true, category: "PROVIDER_ERROR", message };
}

/** Staff-facing delivery label for WhatsApp (and shared communication history). */
export type StaffWhatsAppDeliveryLabel =
  | "Queued"
  | "Processing"
  | "Sent"
  | "Delivered"
  | "Read"
  | "Failed"
  | "Cancelled"
  | "Skipped";

export function staffWhatsAppDeliveryLabel(input: {
  status: string;
  providerMessageId?: string | null;
}): StaffWhatsAppDeliveryLabel {
  const accepted = Boolean(input.providerMessageId?.trim());
  switch (input.status) {
    case "PENDING":
      return "Queued";
    case "PROCESSING":
      return "Processing";
    case "FAILED":
      return "Failed";
    case "CANCELLED":
      return "Cancelled";
    case "SKIPPED":
      return "Skipped";
    case "DELIVERED":
      return "Delivered";
    case "READ":
      return "Read";
    case "SENT":
      return accepted ? "Sent" : "Processing";
    default:
      return "Queued";
  }
}
