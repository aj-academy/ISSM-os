import "server-only";

import { safeCommunicationErrorMessage } from "@/lib/admissions/communications/policy";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";

export type WhatsAppSendResult =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; retryable: boolean; category: string; message: string };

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

/**
 * Send a WhatsApp Cloud API template message.
 * Never logs access tokens or authorization headers.
 */
export async function sendWhatsAppTemplate(input: {
  institutionId: string;
  to: string;
  templateName: string;
  languageCode?: string;
  bodyParameters?: string[];
}): Promise<WhatsAppSendResult> {
  const { secrets, config } = await loadCommunicationChannelSecrets(input.institutionId, "WHATSAPP");
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    (typeof config.phone_number_id === "string" ? config.phone_number_id : null) ??
    secrets.phone_number_id ??
    secrets.PHONE_NUMBER_ID ??
    "";

  if (!accessToken || !phoneNumberId) {
    return {
      ok: false,
      retryable: false,
      category: "CONFIG_ERROR",
      message: "WhatsApp channel is not configured.",
    };
  }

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
    const response = await fetch(
      `https://graph.facebook.com/v19.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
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
      },
    );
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
