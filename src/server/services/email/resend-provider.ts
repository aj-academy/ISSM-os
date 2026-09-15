import "server-only";

import { getServerEnv, isResendConfigured } from "@/lib/env/server";
import { isRetryableProviderError, sanitizeProviderError } from "@/lib/notifications/retry";
import type { EmailMessage, EmailProvider, ProviderResult } from "@/server/services/email/provider";

export class ResendProvider implements EmailProvider {
  async send(message: EmailMessage): Promise<ProviderResult> {
    if (!isResendConfigured()) {
      return {
        ok: false,
        retryable: false,
        code: "NOT_CONFIGURED",
        message: "Email provider is not configured.",
      };
    }
    const env = getServerEnv();
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
          "Idempotency-Key": message.idempotencyKey,
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { id?: string; message?: string };
      if (response.ok) {
        return { ok: true, status: "PROVIDER_ACCEPTED", providerMessageId: payload.id ?? null };
      }
      const code = String(response.status);
      return {
        ok: false,
        retryable: isRetryableProviderError(code),
        code,
        message: sanitizeProviderError(payload.message ?? response.statusText),
      };
    } catch {
      return {
        ok: false,
        retryable: true,
        code: "NETWORK",
        message: "Email provider network error.",
      };
    }
  }
}

export function createEmailProvider(): EmailProvider {
  return new ResendProvider();
}
