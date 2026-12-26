import "server-only";

import { safeCommunicationErrorMessage } from "@/lib/admissions/communications/policy";
import {
  WHATSAPP_GRAPH_REQUEST_TIMEOUT_MS,
  buildWhatsAppMessagesUrl,
  classifyWhatsAppProviderError,
  evaluateWhatsAppSendGate,
  isApprovedWhatsAppTemplateName,
  isSafeWhatsAppMediaLink,
  isWhatsAppCustomerServiceWindowOpen,
  normalizeWhatsAppE164,
  parseWhatsAppChannelSecurityConfig,
  type WhatsAppConsentStatus,
  type WhatsAppSendGateReason,
  type WhatsAppSessionMediaType,
} from "@/lib/admissions/communications/whatsapp-security";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import {
  loadWhatsAppConsentBundle,
  loadWhatsAppConsentStatus,
} from "@/server/services/admissions/communications/whatsapp-consent";
import { evaluateWhatsAppQaDiagnosticOnlyOutbound } from "@/server/services/admissions/communications/whatsapp-qa-diagnostic-only";
import { createServiceRoleClient } from "@/server/db/service-role-client";

export type WhatsAppSendResult =
  | { ok: true; providerMessageId: string | null }
  | {
      ok: false;
      retryable: boolean;
      category: string;
      message: string;
      gateReason?: WhatsAppSendGateReason;
    };

type MetaErrorBody = {
  messages?: Array<{ id?: string }>;
  error?: { message?: string; code?: number; error_subcode?: number; type?: string };
};

type LoadedChannel = {
  accessToken: string;
  phoneNumberId: string;
  graphApiVersion: string;
  enabled: boolean;
  liveEnabled: boolean;
  rateLimitPerHour: number;
};

async function loadWhatsAppChannel(institutionId: string): Promise<LoadedChannel> {
  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";
  return {
    accessToken,
    phoneNumberId,
    graphApiVersion: security.graphApiVersion,
    enabled,
    liveEnabled: security.liveEnabled,
    rateLimitPerHour: security.rateLimitPerHour,
  };
}

function gateToResult(
  gate: ReturnType<typeof evaluateWhatsAppSendGate>,
): WhatsAppSendResult | null {
  if (gate.allowed) return null;
  return {
    ok: false,
    retryable: false,
    category: gate.reason,
    message: gate.message,
    gateReason: gate.reason,
  };
}

async function resolveConsent(input: {
  institutionId: string;
  leadId?: string | null;
  consentStatus?: WhatsAppConsentStatus | null;
}): Promise<WhatsAppConsentStatus | null> {
  if (input.consentStatus !== undefined) return input.consentStatus;
  return loadWhatsAppConsentStatus({
    institutionId: input.institutionId,
    leadId: input.leadId ?? null,
  });
}

async function loadTemplateSendMeta(input: {
  institutionId: string;
  templateCode?: string | null;
  templateName?: string | null;
}): Promise<{ metaCategory: string | null; metaStatus: string | null }> {
  const code = String(input.templateCode ?? "").trim();
  const name = String(input.templateName ?? "").trim();
  if (!code && !name) return { metaCategory: null, metaStatus: null };
  const service = createServiceRoleClient();
  let query = service
    .from("admission_communication_templates")
    .select("meta_category, meta_status")
    .eq("institution_id", input.institutionId)
    .eq("channel", "WHATSAPP")
    .limit(1);
  query = code ? query.eq("code", code) : query.eq("whatsapp_template_name", name);
  const { data, error } = await query.maybeSingle();
  if (error || !data) return { metaCategory: null, metaStatus: null };
  return {
    metaCategory: typeof data.meta_category === "string" ? data.meta_category : null,
    metaStatus: typeof data.meta_status === "string" ? data.meta_status : null,
  };
}

async function enforceCommonGates(input: {
  institutionId: string;
  leadId?: string | null;
  consentStatus?: WhatsAppConsentStatus | null;
  marketingConsentStatus?: WhatsAppConsentStatus | null;
  diagnosticExplicitConsent?: boolean;
  dataClass?: string | null;
  to: string;
  /** Session text/media — always blocked in QA diagnostic-only mode. */
  isSessionMessage?: boolean;
  /** Required for template sends when QA diagnostic-only mode is active. */
  triggerSource?: string | null;
  templateCode?: string | null;
  templateName?: string | null;
  requireMetaApproved?: boolean;
  metaCategory?: string | null;
  metaStatus?: string | null;
}): Promise<{ channel: LoadedChannel; to: string } | WhatsAppSendResult> {
  const channel = await loadWhatsAppChannel(input.institutionId);
  const consentStatus = await resolveConsent(input);
  const consentBundle =
    input.marketingConsentStatus !== undefined
      ? { status: consentStatus, marketingStatus: input.marketingConsentStatus }
      : await loadWhatsAppConsentBundle({
          institutionId: input.institutionId,
          leadId: input.leadId ?? null,
        });
  const templateMeta =
    input.metaCategory != null || input.metaStatus != null
      ? { metaCategory: input.metaCategory ?? null, metaStatus: input.metaStatus ?? null }
      : input.requireMetaApproved || input.templateCode || input.templateName
        ? await loadTemplateSendMeta({
            institutionId: input.institutionId,
            templateCode: input.templateCode,
            templateName: input.templateName,
          })
        : { metaCategory: null, metaStatus: null };
  const blocked = gateToResult(
    evaluateWhatsAppSendGate({
      channelEnabled: channel.enabled,
      liveEnabled: channel.liveEnabled,
      consentStatus,
      hasAccessToken: Boolean(channel.accessToken),
      hasPhoneNumberId: Boolean(channel.phoneNumberId),
      diagnosticExplicitConsent: input.diagnosticExplicitConsent === true,
      dataClass: input.dataClass,
      metaCategory: templateMeta.metaCategory,
      marketingConsentStatus: consentBundle.marketingStatus,
      metaStatus: templateMeta.metaStatus,
      requireMetaApproved: input.requireMetaApproved === true,
    }),
  );
  if (blocked) return blocked;

  const to = normalizeWhatsAppE164(input.to);
  if (!to) {
    return {
      ok: false,
      retryable: false,
      category: "INVALID_RECIPIENT",
      message: "Recipient mobile must be a valid E.164 number.",
      gateReason: "INVALID_RECIPIENT",
    };
  }

  const qaGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
    isSessionMessage: input.isSessionMessage === true,
    triggerSource: input.triggerSource,
    templateCode: input.templateCode,
    phoneNumberId: channel.phoneNumberId,
    recipientMobile: to,
  });
  if (!qaGate.allowed) {
    return {
      ok: false,
      retryable: false,
      category: qaGate.category,
      message: qaGate.message,
    };
  }

  return { channel, to };
}

function mapMetaError(status: number, body: MetaErrorBody): WhatsAppSendResult {
  const classified = classifyWhatsAppProviderError({
    httpStatus: status,
    code: body.error?.code,
    message: body.error?.message,
  });
  return {
    ok: false,
    retryable: classified.retryable,
    category: classified.category,
    message: safeCommunicationErrorMessage(classified.message),
  };
}

/**
 * POST to Meta Graph messages endpoint with timeout.
 * Never logs access tokens or authorization headers.
 * Injectable fetch for unit tests — production uses global fetch.
 */
export async function postWhatsAppGraphMessage(input: {
  phoneNumberId: string;
  graphApiVersion: string;
  accessToken: string;
  body: Record<string, unknown>;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<WhatsAppSendResult> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeoutMs = input.timeoutMs ?? WHATSAPP_GRAPH_REQUEST_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(
      buildWhatsAppMessagesUrl(input.phoneNumberId, input.graphApiVersion),
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input.body),
        signal: controller.signal,
      },
    );
    const payload = (await response.json().catch(() => ({}))) as MetaErrorBody;
    if (!response.ok) return mapMetaError(response.status, payload);
    return { ok: true, providerMessageId: payload.messages?.[0]?.id ?? null };
  } catch (error) {
    const aborted =
      (error instanceof Error && error.name === "AbortError") ||
      (typeof error === "object" &&
        error !== null &&
        "name" in error &&
        (error as { name?: string }).name === "AbortError");
    return {
      ok: false,
      retryable: true,
      category: aborted ? "PROVIDER_TIMEOUT" : "PROVIDER_ERROR",
      message: aborted
        ? "WhatsApp provider request timed out."
        : "WhatsApp provider network error.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Evaluate institution + consent gates without calling Meta.
 * Used by the worker for early permanent failure / skip decisions.
 */
export async function preflightWhatsAppSend(input: {
  institutionId: string;
  leadId?: string | null;
  consentStatus?: WhatsAppConsentStatus | null;
  diagnosticExplicitConsent?: boolean;
  to?: string | null;
  isSessionMessage?: boolean;
  triggerSource?: string | null;
  templateCode?: string | null;
  dataClass?: string | null;
}): Promise<WhatsAppSendResult | { ok: true; ready: true; rateLimitPerHour: number }> {
  const channel = await loadWhatsAppChannel(input.institutionId);
  const consentStatus = await resolveConsent(input);
  const blocked = gateToResult(
    evaluateWhatsAppSendGate({
      channelEnabled: channel.enabled,
      liveEnabled: channel.liveEnabled,
      consentStatus,
      hasAccessToken: Boolean(channel.accessToken),
      hasPhoneNumberId: Boolean(channel.phoneNumberId),
      diagnosticExplicitConsent: input.diagnosticExplicitConsent === true,
      dataClass: input.dataClass,
    }),
  );
  if (blocked) return blocked;
  let normalizedTo: string | null = null;
  if (input.to != null && input.to !== "") {
    normalizedTo = normalizeWhatsAppE164(input.to);
    if (!normalizedTo) {
      return {
        ok: false,
        retryable: false,
        category: "INVALID_RECIPIENT",
        message: "Recipient mobile must be a valid E.164 number.",
        gateReason: "INVALID_RECIPIENT",
      };
    }
  }
  const qaGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
    isSessionMessage: input.isSessionMessage === true,
    triggerSource: input.triggerSource,
    templateCode: input.templateCode,
    phoneNumberId: channel.phoneNumberId,
    recipientMobile: normalizedTo,
  });
  if (!qaGate.allowed) {
    return {
      ok: false,
      retryable: false,
      category: qaGate.category,
      message: qaGate.message,
    };
  }
  return { ok: true, ready: true, rateLimitPerHour: channel.rateLimitPerHour };
}

/**
 * Send a WhatsApp Cloud API template message (outside or inside the CS window).
 * Hard-refuses when channel is disabled, live kill switch is off, or consent is missing/opted out.
 */
export async function sendWhatsAppTemplate(input: {
  institutionId: string;
  to: string;
  templateName: string;
  languageCode?: string;
  bodyParameters?: string[];
  leadId?: string | null;
  /** When provided, skips a second consent DB read. */
  consentStatus?: WhatsAppConsentStatus | null;
  /** Staff diagnostic allowlist path only — see evaluateWhatsAppSendGate. */
  diagnosticExplicitConsent?: boolean;
  /** Job trigger — required under QA diagnostic-only mode. */
  triggerSource?: string | null;
  /** Internal template code (e.g. WHATSAPP_LIVE_QA) — not the Meta name. */
  templateCode?: string | null;
  /** Stored actor/record class. TEST never reaches Meta. */
  dataClass?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<WhatsAppSendResult> {
  const gated = await enforceCommonGates({
    ...input,
    isSessionMessage: false,
    triggerSource: input.triggerSource,
    templateCode: input.templateCode,
    templateName: input.templateName,
    requireMetaApproved: input.diagnosticExplicitConsent !== true,
  });
  if ("ok" in gated && gated.ok === false) return gated;
  const { channel, to } = gated as { channel: LoadedChannel; to: string };

  if (!isApprovedWhatsAppTemplateName(input.templateName)) {
    return {
      ok: false,
      retryable: false,
      category: "INVALID_TEMPLATE",
      message: "WhatsApp template name is invalid.",
      gateReason: "INVALID_TEMPLATE",
    };
  }

  const language = (input.languageCode ?? "en").trim() || "en";
  const components =
    input.bodyParameters && input.bodyParameters.length > 0
      ? [
          {
            type: "body",
            parameters: input.bodyParameters.map((text) => ({
              type: "text",
              text: String(text).slice(0, 1024),
            })),
          },
        ]
      : undefined;

  return postWhatsAppGraphMessage({
    phoneNumberId: channel.phoneNumberId,
    graphApiVersion: channel.graphApiVersion,
    accessToken: channel.accessToken,
    fetchImpl: input.fetchImpl,
    body: {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template: {
        name: input.templateName.trim(),
        language: { code: language },
        ...(components ? { components } : {}),
      },
    },
  });
}

/**
 * Session-window free-form text. Requires an open customer-service window.
 * Never bypasses consent / live / channel gates.
 */
export async function sendWhatsAppSessionText(input: {
  institutionId: string;
  to: string;
  body: string;
  leadId?: string | null;
  consentStatus?: WhatsAppConsentStatus | null;
  customerServiceWindowExpiresAt: string | Date | null;
  previewUrl?: boolean;
  dataClass?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<WhatsAppSendResult> {
  if (!isWhatsAppCustomerServiceWindowOpen(input.customerServiceWindowExpiresAt)) {
    return {
      ok: false,
      retryable: false,
      category: "SESSION_WINDOW_CLOSED",
      message: "The 24-hour reply window is closed. Use an approved template.",
      gateReason: "SESSION_WINDOW_CLOSED",
    };
  }
  const text = String(input.body ?? "").trim();
  if (!text || text.length > 4096) {
    return {
      ok: false,
      retryable: false,
      category: "INVALID_DATA",
      message: "Session text must be 1–4096 characters.",
    };
  }

  const gated = await enforceCommonGates({
    ...input,
    isSessionMessage: true,
    triggerSource: "MANUAL",
    templateCode: null,
  });
  if ("ok" in gated && gated.ok === false) return gated;
  const { channel, to } = gated as { channel: LoadedChannel; to: string };

  return postWhatsAppGraphMessage({
    phoneNumberId: channel.phoneNumberId,
    graphApiVersion: channel.graphApiVersion,
    accessToken: channel.accessToken,
    fetchImpl: input.fetchImpl,
    body: {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: {
        preview_url: input.previewUrl === true,
        body: text,
      },
    },
  });
}

/**
 * Session-window media by HTTPS link (image/document/audio/video).
 * Requires an open customer-service window. Does not upload media to Meta.
 */
export async function sendWhatsAppSessionMedia(input: {
  institutionId: string;
  to: string;
  mediaType: WhatsAppSessionMediaType;
  link: string;
  caption?: string | null;
  filename?: string | null;
  leadId?: string | null;
  consentStatus?: WhatsAppConsentStatus | null;
  customerServiceWindowExpiresAt: string | Date | null;
  dataClass?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<WhatsAppSendResult> {
  if (!isWhatsAppCustomerServiceWindowOpen(input.customerServiceWindowExpiresAt)) {
    return {
      ok: false,
      retryable: false,
      category: "SESSION_WINDOW_CLOSED",
      message: "The 24-hour reply window is closed. Use an approved template.",
      gateReason: "SESSION_WINDOW_CLOSED",
    };
  }
  if (!isSafeWhatsAppMediaLink(input.link)) {
    return {
      ok: false,
      retryable: false,
      category: "INVALID_MEDIA",
      message: "Media link must be a valid HTTPS URL.",
      gateReason: "INVALID_MEDIA",
    };
  }

  const gated = await enforceCommonGates({
    ...input,
    isSessionMessage: true,
    triggerSource: "MANUAL",
    templateCode: null,
  });
  if ("ok" in gated && gated.ok === false) return gated;
  const { channel, to } = gated as { channel: LoadedChannel; to: string };

  const media: Record<string, unknown> = { link: input.link.trim() };
  if (input.caption?.trim() && (input.mediaType === "image" || input.mediaType === "document" || input.mediaType === "video")) {
    media.caption = input.caption.trim().slice(0, 1024);
  }
  if (input.filename?.trim() && input.mediaType === "document") {
    media.filename = input.filename.trim().slice(0, 240);
  }

  return postWhatsAppGraphMessage({
    phoneNumberId: channel.phoneNumberId,
    graphApiVersion: channel.graphApiVersion,
    accessToken: channel.accessToken,
    fetchImpl: input.fetchImpl,
    body: {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: input.mediaType,
      [input.mediaType]: media,
    },
  });
}

export function verifyWhatsAppWebhookChallenge(input: {
  mode: string | null;
  verifyToken: string | null;
  challenge: string | null;
  expectedToken: string;
}) {
  if (input.mode !== "subscribe") return null;
  if (!input.challenge || !input.verifyToken || !input.expectedToken) return null;
  if (input.verifyToken !== input.expectedToken) return null;
  return input.challenge;
}
