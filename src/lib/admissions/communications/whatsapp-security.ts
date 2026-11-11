/**
 * Pure WhatsApp send-gate policy (no I/O).
 * Used by the Cloud API adapter, worker, and unit tests.
 */

/** Meta Graph versions documented as current for Cloud API messaging (Nov 2026). */
export const WHATSAPP_GRAPH_API_VERSION_DEFAULT = "v26.0";

/** Latest Graph API version per Meta changelog at plan time — prefer explicit pin via config. */
export const WHATSAPP_GRAPH_API_VERSION_LATEST_DOCUMENTED = "v27.0";

/** Retired pin previously hard-coded in the adapter (past Available Until 2026-05-21). */
export const WHATSAPP_GRAPH_API_VERSION_LEGACY = "v19.0";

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

export type WhatsAppSendGateReason =
  | "CHANNEL_DISABLED"
  | "LIVE_KILL_SWITCH"
  | "CONSENT_REQUIRED"
  | "OPTED_OUT"
  | "CONSENT_DENIED"
  | "CONFIG_ERROR";

export type WhatsAppSendGateResult =
  | { allowed: true }
  | { allowed: false; reason: WhatsAppSendGateReason; message: string; retryable: false };

export type WhatsAppChannelSecurityConfig = {
  phoneNumberId: string | null;
  wabaId: string | null;
  graphApiVersion: string;
  /** Institution kill switch — must be true for any live Meta send. Defaults false. */
  liveEnabled: boolean;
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
  };
}

export function buildWhatsAppMessagesUrl(phoneNumberId: string, graphApiVersion: string) {
  const version = graphApiVersion.startsWith("v") ? graphApiVersion : `v${graphApiVersion}`;
  return `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`;
}

/**
 * Hard gates evaluated immediately before any Meta send.
 * Consent must be GRANTED; OPTED_OUT / DENIED / UNKNOWN all refuse.
 */
export function evaluateWhatsAppSendGate(input: {
  channelEnabled: boolean;
  liveEnabled: boolean;
  consentStatus: WhatsAppConsentStatus | null;
  hasAccessToken: boolean;
  hasPhoneNumberId: boolean;
}): WhatsAppSendGateResult {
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
