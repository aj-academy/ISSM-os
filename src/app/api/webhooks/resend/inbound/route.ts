import { NextResponse } from "next/server";
import { isEmailInboundEnabled, parseResendInboundIdentity } from "@/lib/email/inbound-feature";
import { processInboundEmailIdentity } from "@/server/services/email/inbound-processor";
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
 * 4. ISSM_EMAIL_INBOUND_ROUTING_JSON mailbox → institution map
 * 5. Migration 20261110190000_email_inbound_events applied in target env
 * 6. Product-approved lead/student lookup before CRM write (persistence still gated)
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

  const { decision, routedInstitutionId } = processInboundEmailIdentity({ identity });

  // CRM / email_inbound_events persistence is intentionally not activated until
  // migration + routing + recipient lookup are approved for the target environment.
  return NextResponse.json({
    ok: true,
    accepted: true,
    crmAssociated: false,
    decision: decision.outcome,
    quarantineReason: decision.outcome === "QUARANTINED" ? decision.reason : null,
    routedInstitutionPresent: Boolean(routedInstitutionId),
    reason: "INBOUND_PERSISTENCE_NOT_ACTIVATED",
  });
}
