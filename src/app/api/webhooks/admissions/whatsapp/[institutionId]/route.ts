import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import { processWhatsAppInboundWebhook } from "@/server/services/admissions/communications/whatsapp-inbound";
import { verifyWhatsAppWebhookChallenge } from "@/server/services/admissions/communications/whatsapp";
import { verifyMetaSignature } from "@/lib/admissions/integration-crypto";
import { parseWhatsAppChannelSecurityConfig } from "@/lib/admissions/communications/whatsapp-security";
import { logger } from "@/lib/logger/logger";

export const dynamic = "force-dynamic";

const MAX_BYTES = 256 * 1024;

/**
 * Meta WhatsApp Cloud API webhook.
 * Path: /api/webhooks/admissions/whatsapp/[institutionId]
 *
 * GET — subscription challenge (enabled channel + verify token).
 * POST — signed inbound messages + delivery statuses (W3).
 * No secrets in responses. Invalid signatures are rejected.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ institutionId: string }> },
) {
  const { institutionId } = await context.params;
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  const service = createServiceRoleClient();
  const { data: channel } = await service
    .from("admission_communication_channels")
    .select("id, enabled")
    .eq("institution_id", institutionId)
    .eq("channel", "WHATSAPP")
    .eq("enabled", true)
    .maybeSingle();
  if (!channel) {
    return new NextResponse("Not found", { status: 404 });
  }

  const { secrets } = await loadCommunicationChannelSecrets(institutionId, "WHATSAPP");
  const expected = secrets.verify_token ?? secrets.VERIFY_TOKEN ?? "";
  const verified = verifyWhatsAppWebhookChallenge({
    mode,
    verifyToken: token,
    challenge,
    expectedToken: expected,
  });
  if (!verified) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(verified, { status: 200 });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ institutionId: string }> },
) {
  const { institutionId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(institutionId)) {
    return NextResponse.json({ ok: false }, { status: 404 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BYTES) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }

  const rawBody = await request.text();
  const byteLength = Buffer.byteLength(rawBody, "utf8");
  if (byteLength > MAX_BYTES) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }

  const service = createServiceRoleClient();
  const { data: institution } = await service
    .from("institutions")
    .select("id")
    .eq("id", institutionId)
    .maybeSingle();
  if (!institution) {
    return NextResponse.json({ ok: false }, { status: 404 });
  }

  const { secrets, config } = await loadCommunicationChannelSecrets(institutionId, "WHATSAPP");
  const appSecret = secrets.app_secret ?? secrets.APP_SECRET ?? "";
  if (!appSecret || !verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256"), appSecret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const security = parseWhatsAppChannelSecurityConfig(config);
  const secretPhone =
    (typeof secrets.phone_number_id === "string" && secrets.phone_number_id.trim()) ||
    (typeof secrets.PHONE_NUMBER_ID === "string" && secrets.PHONE_NUMBER_ID.trim()) ||
    "";
  const expectedPhoneNumberId = security.phoneNumberId || secretPhone;

  if (!expectedPhoneNumberId) {
    // Signed but misconfigured — acknowledge without processing to avoid Meta retries storms,
    // while recording nothing sensitive.
    logger.error("WhatsApp webhook missing phone_number_id configuration", {
      institutionPresent: true,
    });
    return NextResponse.json({ ok: true, ignored: "CONFIG" });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  try {
    const result = await processWhatsAppInboundWebhook({
      institutionId,
      phoneNumberIdExpected: expectedPhoneNumberId,
      rawBody,
      payload,
    });
    return NextResponse.json({
      ok: true,
      duplicate: result.duplicateWebhook,
      inbound: result.inboundProcessed,
      inboundDuplicates: result.inboundDuplicates,
      statuses: result.statusesProcessed,
    });
  } catch (error) {
    logger.error("WhatsApp webhook processing failed", {
      code: error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN",
    });
    // Return 500 so Meta retries recoverable failures; ledger marks FAILED for ops.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
