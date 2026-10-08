import "server-only";

import {
  isRetryableCommunicationFailure,
  plainTextToHtmlTemplate,
  renderTemplate,
  renderTemplateHtml,
  safeCommunicationErrorMessage,
} from "@/lib/admissions/communications/policy";
import { createEmailProvider } from "@/server/services/email/create-email-provider";
import type { EmailProvider } from "@/server/services/email/provider";
import type { AdmissionCommunicationTemplate } from "@/types/admissions";

export type EmailSendResult =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; retryable: boolean; category: string; message: string };

export async function sendCommunicationEmail(
  input: {
    to: string;
    template: AdmissionCommunicationTemplate;
    vars: Record<string, string | null | undefined>;
    idempotencyKey: string;
  },
  provider: EmailProvider = createEmailProvider(),
): Promise<EmailSendResult> {
  const subject = renderTemplate(input.template.subject ?? "Admissions update", input.vars);
  const text = renderTemplate(input.template.body_text ?? "", input.vars);
  const html = renderTemplateHtml(
    input.template.body_html?.trim()
      ? input.template.body_html
      : plainTextToHtmlTemplate(input.template.body_text ?? ""),
    input.vars,
  );
  if (!input.to.trim()) {
    return { ok: false, retryable: false, category: "INVALID_DATA", message: "Missing recipient email." };
  }

  const result = await provider.send({
    to: input.to.trim(),
    subject,
    text,
    html,
    idempotencyKey: input.idempotencyKey,
  });

  if (result.ok) {
    return { ok: true, providerMessageId: result.providerMessageId };
  }

  const category =
    result.code === "NOT_CONFIGURED"
      ? "CONFIG_ERROR"
      : result.code === "401" || result.code === "403"
        ? "AUTH_ERROR"
        : result.code === "429"
          ? "RATE_LIMITED"
          : result.retryable
            ? "PROVIDER_ERROR"
            : "PERMANENT_FAILURE";

  return {
    ok: false,
    retryable: isRetryableCommunicationFailure(category) && result.retryable,
    category,
    message: safeCommunicationErrorMessage(result.message),
  };
}
