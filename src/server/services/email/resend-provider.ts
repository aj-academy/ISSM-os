import "server-only";

import { getServerEnv, isResendConfigured } from "@/lib/env/server";
import { isRetryableProviderError, sanitizeProviderError } from "@/lib/notifications/retry";
import type { EmailMessage, EmailProvider, ProviderResult } from "@/server/services/email/provider";

export class ResendProvider implements EmailProvider {
  /** `apiKey` overrides RESEND_API_KEY (e.g. an institution's encrypted key). */
  constructor(private readonly options: { apiKey?: string } = {}) {}

  async send(message: EmailMessage): Promise<ProviderResult> {
    const env = getServerEnv();
    const apiKey = this.options.apiKey || (isResendConfigured() ? env.RESEND_API_KEY : "");
    const from = message.from || env.EMAIL_FROM;
    if (!apiKey || !from.includes("@")) {
      return {
        ok: false,
        retryable: false,
        code: "NOT_CONFIGURED",
        message: "Email provider is not configured.",
      };
    }
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": message.idempotencyKey,
        },
        body: JSON.stringify({
          from,
          to: [message.to],
          ...(message.cc?.length ? { cc: message.cc } : {}),
          ...(message.bcc?.length ? { bcc: message.bcc } : {}),
          subject: message.subject,
          text: message.text,
          html: message.html,
          ...(message.replyTo ? { reply_to: message.replyTo } : {}),
          ...(message.attachments?.length
            ? {
                attachments: message.attachments.map((attachment) => ({
                  filename: attachment.filename,
                  content: attachment.content.toString("base64"),
                  content_id: attachment.cid,
                  content_type: attachment.contentType,
                })),
              }
            : {}),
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
