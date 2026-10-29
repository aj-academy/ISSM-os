import "server-only";

import {
  isRetryableCommunicationFailure,
  plainTextToHtmlTemplate,
  renderTemplate,
  renderTemplateHtml,
  safeCommunicationErrorMessage,
} from "@/lib/admissions/communications/policy";
import { isNonDeliverableOutboundEmail } from "@/lib/email/outbound-recipient-policy";
import { prepareInstitutionEmail } from "@/lib/email/prepare-institution-email";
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
  const bodyHtml = renderTemplateHtml(
    input.template.body_html?.trim()
      ? input.template.body_html
      : plainTextToHtmlTemplate(input.template.body_text ?? ""),
    input.vars,
  );
  const institutionName = input.vars.institution_name?.trim() || null;
  const supportEmail = input.vars.support_email?.trim() || null;
  const prepared = prepareInstitutionEmail({
    bodyHtml,
    institutionName,
    supportEmail,
    previewText: subject,
  });
  if (!input.to.trim()) {
    return { ok: false, retryable: false, category: "INVALID_DATA", message: "Missing recipient email." };
  }
  if (isNonDeliverableOutboundEmail(input.to)) {
    return {
      ok: false,
      retryable: false,
      category: "INVALID_DATA",
      message: "Recipient address uses a non-deliverable or synthetic domain.",
    };
  }

  const result = await provider.send({
    to: input.to.trim(),
    subject,
    text,
    html: prepared.html,
    idempotencyKey: input.idempotencyKey,
    attachments: prepared.logoAttachment ? [prepared.logoAttachment] : undefined,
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
