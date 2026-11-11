import "server-only";

import { isNonDeliverableOutboundEmail } from "@/lib/email/outbound-recipient-policy";
import { resolveAppUrl } from "@/lib/env/app-url";
import { isOutboundEmailConfigured } from "@/lib/env/server";
import { ISSM_INSTITUTION_DISPLAY_NAME } from "@/lib/email/institution-branding";
import { logger } from "@/lib/logger/logger";
import {
  isPlacementEmailEventEnabled,
  type PlacementEmailEventKey,
} from "@/lib/placement/placement-email-feature";
import { buildPlacementEmailPlan } from "@/lib/placement/placement-email-templates";
import { createEmailProvider } from "@/server/services/email/create-email-provider";
import type { EmailProvider } from "@/server/services/email/provider";

/**
 * Product-gated Placements transactional send.
 * Default: master flag OFF and every event policy false → no provider calls.
 */
export async function maybeSendPlacementTransactionalEmail(
  input: {
    eventKey: PlacementEmailEventKey;
    toEmail: string | null | undefined;
    recipientName: string;
    institutionName?: string | null;
    summaryLine: string;
    idempotencyKey: string;
    ctaPath?: string;
  },
  provider: EmailProvider = createEmailProvider(),
): Promise<{ sent: boolean; reason?: string }> {
  if (!isPlacementEmailEventEnabled(input.eventKey)) {
    return { sent: false, reason: "EVENT_DISABLED" };
  }
  if (!isOutboundEmailConfigured()) {
    return { sent: false, reason: "EMAIL_PROVIDER_NOT_CONFIGURED" };
  }

  const appUrl = resolveAppUrl().replace(/\/$/, "");
  const plan = buildPlacementEmailPlan({
    eventKey: input.eventKey,
    enabled: true,
    toEmail: input.toEmail,
    recipientName: input.recipientName,
    institutionName: input.institutionName?.trim() || ISSM_INSTITUTION_DISPLAY_NAME,
    summaryLine: input.summaryLine,
    ctaUrl: `${appUrl}${input.ctaPath ?? "/placements"}`,
    idempotencyKey: input.idempotencyKey,
  });
  if (!plan.shouldSend) {
    return { sent: false, reason: plan.reason };
  }
  if (isNonDeliverableOutboundEmail(plan.to)) {
    return { sent: false, reason: "NON_DELIVERABLE_RECIPIENT" };
  }

  try {
    const result = await provider.send({
      to: plan.to,
      subject: plan.rendered.subject,
      text: plan.rendered.text,
      html: plan.rendered.html,
      idempotencyKey: plan.idempotencyKey,
      attachments: plan.rendered.attachments.length > 0 ? plan.rendered.attachments : undefined,
    });
    if (!result.ok) {
      logger.warn("Placement transactional email not accepted", {
        code: result.code,
        eventKey: input.eventKey,
      });
      return { sent: false, reason: result.code };
    }
    return { sent: true };
  } catch (error) {
    logger.warn("Placement transactional email failed", {
      eventKey: input.eventKey,
      message: error instanceof Error ? error.message : "unknown",
    });
    return { sent: false, reason: "SEND_EXCEPTION" };
  }
}
