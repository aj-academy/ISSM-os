import { NextResponse } from "next/server";
import {
  inboundCrmRemark,
  isEmailInboundEnabled,
  parseResendInboundIdentity,
} from "@/lib/email/inbound-feature";
import { logger } from "@/lib/logger/logger";
import { verifyResendWebhook } from "@/server/services/email/webhook";

export const dynamic = "force-dynamic";

/**
 * Resend inbound email webhook (DISABLED by default).
 * Path: /api/webhooks/resend/inbound
 *
 * Activation requires:
 * 1. ISSM_EMAIL_INBOUND_ENABLED=true
 * 2. RESEND_WEBHOOK_SECRET configured
 * 3. Resend inbound domain + DNS MX approved by ops
 * 4. Product mapping of inbound address → institution/lead (still BLOCKED without that contract)
 *
 * This route never stores message bodies or attachment bytes.
 */
export async function POST(request: Request) {
  if (!isEmailInboundEnabled()) {
    return NextResponse.json(
      { ok: false, reason: "INBOUND_DISABLED" },
      { status: 404 },
    );
  }

  const payload = await request.text();
  if (!verifyResendWebhook(request.headers, payload)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(payload) as unknown;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const identity = parseResendInboundIdentity(parsed);
  if (!identity) {
    return NextResponse.json({ ok: false, reason: "UNRECOGNIZED_PAYLOAD" }, { status: 400 });
  }

  // Persistence into CRM is intentionally not activated here: lead/institution
  // routing requires approved inbound address → institution mapping (see EMAIL-COMPLETION reports).
  logger.info("Inbound email webhook accepted but CRM association is not activated", {
    providerMessageId: identity.providerMessageId,
    hasFrom: Boolean(identity.fromEmail),
    hasTo: Boolean(identity.toEmail),
    hasInReplyTo: Boolean(identity.inReplyTo),
    hasAttachments: identity.hasAttachments,
    remarkLength: inboundCrmRemark(identity).length,
  });

  return NextResponse.json({
    ok: true,
    accepted: true,
    crmAssociated: false,
    reason: "INBOUND_ROUTING_NOT_CONFIGURED",
  });
}
