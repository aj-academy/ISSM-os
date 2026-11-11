import "server-only";

import { safeCommunicationErrorMessage } from "@/lib/admissions/communications/policy";
import {
  buildWhatsAppMessagesUrl,
  evaluateWhatsAppSendGate,
  parseWhatsAppChannelSecurityConfig,
  type WhatsAppConsentStatus,
  type WhatsAppSendGateReason,
} from "@/lib/admissions/communications/whatsapp-security";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import { loadWhatsAppConsentStatus } from "@/server/services/admissions/communications/whatsapp-consent";

export type WhatsAppSendResult =
  | { ok: true; providerMessageId: string | null }
  | {
      ok: false;
      retryable: boolean;
      category: string;
      message: string;
      gateReason?: WhatsAppSendGateReason;
    };

function mapMetaError(status: number, body: { error?: { message?: string; code?: number } }): WhatsAppSendResult {
  const message = safeCommunicationErrorMessage(body.error?.message ?? `HTTP ${status}`);
  if (status === 429 || status === 503) {
    return { ok: false, retryable: true, category: "RATE_LIMITED", message };
  }
  if (status === 401 || status === 403) {
    return { ok: false, retryable: false, category: "AUTH_ERROR", message };
  }
  if (status >= 500) {
    return { ok: false, retryable: true, category: "PROVIDER_ERROR", message };
  }
  if (status >= 400) {
    return { ok: false, retryable: false, category: "INVALID_DATA", message };
  }
  return { ok: false, retryable: true, category: "PROVIDER_ERROR", message };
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

/**
 * Evaluate institution + consent gates without calling Meta.
 * Used by the worker for early permanent failure / skip decisions.
 */
export async function preflightWhatsAppSend(input: {
  institutionId: string;
  leadId?: string | null;
  consentStatus?: WhatsAppConsentStatus | null;
}): Promise<WhatsAppSendResult | { ok: true; ready: true }> {
  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    input.institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";
  const consentStatus =
    input.consentStatus !== undefined
      ? input.consentStatus
      : await loadWhatsAppConsentStatus({
          institutionId: input.institutionId,
          leadId: input.leadId,
        });

  const blocked = gateToResult(
    evaluateWhatsAppSendGate({
      channelEnabled: enabled,
      liveEnabled: security.liveEnabled,
      consentStatus,
      hasAccessToken: Boolean(accessToken),
      hasPhoneNumberId: Boolean(phoneNumberId),
    }),
  );
  if (blocked) return blocked;
  return { ok: true, ready: true };
}

/**
 * Send a WhatsApp Cloud API template message.
 * Never logs access tokens or authorization headers.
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
}): Promise<WhatsAppSendResult> {
  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    input.institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";

  const consentStatus =
    input.consentStatus !== undefined
      ? input.consentStatus
      : await loadWhatsAppConsentStatus({
          institutionId: input.institutionId,
          leadId: input.leadId ?? null,
        });

  const blocked = gateToResult(
    evaluateWhatsAppSendGate({
      channelEnabled: enabled,
      liveEnabled: security.liveEnabled,
      consentStatus,
      hasAccessToken: Boolean(accessToken),
      hasPhoneNumberId: Boolean(phoneNumberId),
    }),
  );
  if (blocked) return blocked;

  const to = input.to.replace(/\D/g, "");
  if (!to) {
    return { ok: false, retryable: false, category: "INVALID_DATA", message: "Invalid recipient mobile." };
  }

  const components =
    input.bodyParameters && input.bodyParameters.length > 0
      ? [
          {
            type: "body",
            parameters: input.bodyParameters.map((text) => ({ type: "text", text })),
          },
        ]
      : undefined;

  try {
    const response = await fetch(buildWhatsAppMessagesUrl(phoneNumberId, security.graphApiVersion), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: input.templateName,
          language: { code: input.languageCode ?? "en" },
          ...(components ? { components } : {}),
        },
      }),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string; code?: number };
    };
    if (!response.ok) return mapMetaError(response.status, payload);
    return { ok: true, providerMessageId: payload.messages?.[0]?.id ?? null };
  } catch {
    return {
      ok: false,
      retryable: true,
      category: "PROVIDER_ERROR",
      message: "WhatsApp provider network error.",
    };
  }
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
