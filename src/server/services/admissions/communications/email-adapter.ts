import "server-only";

import {
  isRetryableCommunicationFailure,
  plainTextToHtmlTemplate,
  renderTemplate,
  renderTemplateHtml,
  safeCommunicationErrorMessage,
} from "@/lib/admissions/communications/policy";
import { parseRecipientList } from "@/lib/email/manual-composer-policy";
import { isNonDeliverableOutboundEmail } from "@/lib/email/outbound-recipient-policy";
import { prepareInstitutionEmail } from "@/lib/email/prepare-institution-email";
import { createEmailProvider } from "@/server/services/email/create-email-provider";
import type {
  EmailInlineAttachment,
  EmailProvider,
} from "@/server/services/email/provider";
import type { AdmissionCommunicationTemplate } from "@/types/admissions";

export type EmailSendResult =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; retryable: boolean; category: string; message: string };

function staffComposeFromVars(vars: Record<string, string | null | undefined>): {
  subject: string;
  text: string;
  cc: string[];
  bcc: string[];
} | null {
  if (String(vars.staff_compose ?? "").trim() !== "1") return null;
  const subject = String(vars.staff_subject ?? "").trim();
  const text = String(vars.staff_body ?? "").trim();
  if (!subject || !text) return null;
  return {
    subject,
    text,
    cc: parseRecipientList(String(vars.staff_cc ?? "")),
    bcc: parseRecipientList(String(vars.staff_bcc ?? "")),
  };
}

export async function sendCommunicationEmail(
  input: {
    to: string;
    cc?: string[];
    bcc?: string[];
    template: AdmissionCommunicationTemplate;
    vars: Record<string, string | null | undefined>;
    idempotencyKey: string;
    /** When set, bypass template subject/body (manual custom composer). */
    customSubject?: string | null;
    customBodyText?: string | null;
    customBodyHtml?: string | null;
    /** Extra file attachments for manual compose (same-request send). */
    extraAttachments?: EmailInlineAttachment[];
  },
  provider: EmailProvider = createEmailProvider(),
): Promise<EmailSendResult> {
  const customSubject = input.customSubject?.trim() || "";
  const customBodyText = input.customBodyText?.trim() || "";
  const useCustom = customSubject.length > 0 && customBodyText.length > 0;
  const staff = staffComposeFromVars(input.vars);
  const subject = useCustom
    ? customSubject
    : staff
      ? staff.subject
      : renderTemplate(input.template.subject ?? "Admissions update", input.vars);
  const text = useCustom
    ? customBodyText
    : staff
      ? staff.text
      : renderTemplate(input.template.body_text ?? "", input.vars);
  const bodyHtml = useCustom
    ? input.customBodyHtml?.trim()
      ? input.customBodyHtml
      : plainTextToHtmlTemplate(customBodyText)
    : staff
      ? plainTextToHtmlTemplate(staff.text)
    : renderTemplateHtml(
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

  const cc = parseRecipientList([...(input.cc ?? []), ...(staff?.cc ?? [])]).filter(
    (email) => !isNonDeliverableOutboundEmail(email),
  );
  const bcc = parseRecipientList([...(input.bcc ?? []), ...(staff?.bcc ?? [])]).filter(
    (email) => !isNonDeliverableOutboundEmail(email),
  );
  const attachments = [
    ...(prepared.logoAttachment ? [prepared.logoAttachment] : []),
    ...(input.extraAttachments ?? []),
  ];

  const result = await provider.send({
    to: input.to.trim(),
    ...(cc.length ? { cc } : {}),
    ...(bcc.length ? { bcc } : {}),
    subject,
    text,
    html: prepared.html,
    idempotencyKey: input.idempotencyKey,
    attachments: attachments.length ? attachments : undefined,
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
