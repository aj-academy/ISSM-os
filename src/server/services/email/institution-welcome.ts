import "server-only";

import { ISSM_INSTITUTION_DISPLAY_NAME } from "@/lib/email/institution-branding";
import { resolveInstitutionLoginUrl } from "@/lib/email/institution-branding-url";
import { isNonDeliverableOutboundEmail } from "@/lib/email/outbound-recipient-policy";
import { renderUserWelcomeEmail } from "@/lib/email/institution-welcome-templates";
import { isOutboundEmailConfigured } from "@/lib/env/server";
import { logger } from "@/lib/logger/logger";
import type { OsModule } from "@/lib/modules/catalog";
import { MODULE_LOGIN } from "@/lib/modules/paths";
import { createEmailProvider } from "@/server/services/email/create-email-provider";
import type { EmailProvider } from "@/server/services/email/provider";

const MODULE_LABELS: Record<OsModule, string> = {
  ADMISSIONS: "Admissions",
  ACADEMICS: "Academics",
  PLACEMENTS: "Placements",
};

/**
 * Best-effort branded welcome after a staff invite.
 * Does not replace Supabase Auth invite mail (activation link lives there).
 * Never fails the invite flow; skips silently when EMAIL_PROVIDER is not configured.
 */
export async function maybeSendInstitutionStaffWelcomeEmail(
  input: {
    to: string;
    fullName: string;
    roleLabel: string;
    module: OsModule;
    activationInviteSent: boolean;
    institutionName?: string | null;
    idempotencyKey: string;
  },
  provider: EmailProvider = createEmailProvider(),
): Promise<{ sent: boolean; skippedReason?: string }> {
  if (!input.activationInviteSent && !input.to) {
    return { sent: false, skippedReason: "NO_RECIPIENT" };
  }
  if (!isOutboundEmailConfigured()) {
    return { sent: false, skippedReason: "EMAIL_PROVIDER_NOT_CONFIGURED" };
  }
  const to = input.to.trim().toLowerCase();
  if (!to.includes("@")) {
    return { sent: false, skippedReason: "INVALID_RECIPIENT" };
  }
  if (isNonDeliverableOutboundEmail(to)) {
    return { sent: false, skippedReason: "NON_DELIVERABLE_RECIPIENT" };
  }

  const loginUrl = resolveInstitutionLoginUrl(MODULE_LOGIN[input.module]);
  const rendered = renderUserWelcomeEmail({
    recipientName: input.fullName,
    roleLabel: input.roleLabel,
    institutionName: input.institutionName ?? ISSM_INSTITUTION_DISPLAY_NAME,
    loginUrl,
    moduleLabel: MODULE_LABELS[input.module],
    activationInviteSent: input.activationInviteSent,
  });

  try {
    const result = await provider.send({
      to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      idempotencyKey: input.idempotencyKey,
      attachments: rendered.attachments.length > 0 ? rendered.attachments : undefined,
    });
    if (!result.ok) {
      logger.warn("Institution staff welcome email was not accepted by provider", {
        code: result.code,
        module: input.module,
      });
      return { sent: false, skippedReason: result.code };
    }
    return { sent: true };
  } catch (error) {
    logger.warn("Institution staff welcome email failed", {
      module: input.module,
      message: error instanceof Error ? error.message : "unknown",
    });
    return { sent: false, skippedReason: "SEND_EXCEPTION" };
  }
}
