import "server-only";

import nodemailer from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import type { Transporter } from "nodemailer";
import { getServerEnv, isSmtpConfigured, parseSmtpSecure } from "@/lib/env/server";
import { sanitizeProviderError } from "@/lib/notifications/retry";
import type { EmailMessage, EmailProvider, ProviderResult } from "@/server/services/email/provider";

function mapSmtpFailure(error: unknown): ProviderResult {
  const err = error as {
    code?: string | number;
    responseCode?: number;
    message?: string;
    response?: string;
  };
  const code = String(err.code ?? err.responseCode ?? "SMTP_ERROR");
  const rawMessage = sanitizeProviderError(err.response ?? err.message ?? "SMTP send failed.");

  if (
    code === "EAUTH" ||
    code === "535" ||
    code === "534" ||
    /auth/i.test(String(err.message ?? "")) ||
    /auth/i.test(String(err.response ?? ""))
  ) {
    return {
      ok: false,
      retryable: false,
      code: "401",
      message: "SMTP authentication failed.",
    };
  }

  if (
    code === "EENVELOPE" ||
    code === "550" ||
    code === "551" ||
    code === "553" ||
    /recipient/i.test(rawMessage)
  ) {
    return {
      ok: false,
      retryable: false,
      code: "INVALID_RECIPIENT",
      message: "SMTP rejected the recipient.",
    };
  }

  if (
    code === "ETIMEDOUT" ||
    code === "ECONNECTION" ||
    code === "ESOCKET" ||
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    /^4\d\d$/.test(code)
  ) {
    return {
      ok: false,
      retryable: true,
      code: "NETWORK",
      message: "SMTP connection error.",
    };
  }

  if (/^5\d\d$/.test(code)) {
    return {
      ok: false,
      retryable: true,
      code,
      message: rawMessage,
    };
  }

  return {
    ok: false,
    retryable: true,
    code: "SMTP_ERROR",
    message: rawMessage,
  };
}

export type SmtpProviderOptions = {
  /** Injected transport for unit tests — never log auth. */
  transporter?: Transporter;
};

export class SmtpProvider implements EmailProvider {
  constructor(private readonly options: SmtpProviderOptions = {}) {}

  async send(message: EmailMessage): Promise<ProviderResult> {
    const env = getServerEnv();
    const from = message.from || env.EMAIL_FROM;
    if (!isSmtpConfigured() && !this.options.transporter) {
      return {
        ok: false,
        retryable: false,
        code: "NOT_CONFIGURED",
        message: "SMTP email provider is not configured.",
      };
    }
    if (!from.includes("@")) {
      return {
        ok: false,
        retryable: false,
        code: "NOT_CONFIGURED",
        message: "EMAIL_FROM is not configured.",
      };
    }
    if (!message.to.trim()) {
      return {
        ok: false,
        retryable: false,
        code: "INVALID_RECIPIENT",
        message: "Missing recipient email.",
      };
    }

    try {
      const transporter =
        this.options.transporter ??
        nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: Number(env.SMTP_PORT),
          secure: parseSmtpSecure(env.SMTP_SECURE),
          auth: {
            user: env.SMTP_USER,
            pass: env.SMTP_PASSWORD,
          },
        } satisfies SMTPTransport.Options);

      const cc = (message.cc ?? []).map((value) => value.trim()).filter(Boolean);
      const bcc = (message.bcc ?? []).map((value) => value.trim()).filter(Boolean);
      const info = await transporter.sendMail({
        from,
        to: message.to.trim(),
        ...(cc.length ? { cc } : {}),
        ...(bcc.length ? { bcc } : {}),
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
        ...(message.attachments?.length
          ? {
              attachments: message.attachments.map((attachment) => ({
                filename: attachment.filename,
                content: attachment.content,
                contentType: attachment.contentType,
                cid: attachment.cid,
                contentDisposition: attachment.cid ? ("inline" as const) : ("attachment" as const),
              })),
            }
          : {}),
        headers: {
          "X-Entity-Ref-ID": message.idempotencyKey,
        },
      });

      return {
        ok: true,
        status: "PROVIDER_ACCEPTED",
        providerMessageId: typeof info.messageId === "string" ? info.messageId : null,
      };
    } catch (error) {
      return mapSmtpFailure(error);
    }
  }
}
