import { NextResponse } from "next/server";
import {
  processMetaLeadAdsWebhook,
  verifyMetaWebhookChallenge,
} from "@/server/services/admissions/providers/meta-lead-ads";
import { loadIntegrationSecrets } from "@/server/services/admissions/integrations";
import { createServiceRoleClient } from "@/server/db/service-role-client";

export const dynamic = "force-dynamic";

const MAX_BYTES = 256 * 1024;

/**
 * Meta Lead Ads webhook.
 * Path: /api/webhooks/admissions/meta/[institutionId]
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
  const { data: integration } = await service
    .from("admission_integrations")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("provider", "META_LEAD_ADS")
    .eq("enabled", true)
    .limit(1)
    .maybeSingle();
  if (!integration) {
    return new NextResponse("Not found", { status: 404 });
  }
  const secrets = await loadIntegrationSecrets(institutionId, integration.id);
  const expected = secrets.verify_token ?? secrets.VERIFY_TOKEN ?? "";
  const verified = verifyMetaWebhookChallenge({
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
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BYTES) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }
  const rawBody = await request.text();
  if (rawBody.length > MAX_BYTES) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }

  const result = await processMetaLeadAdsWebhook({
    institutionId,
    rawBody,
    signatureHeader: request.headers.get("x-hub-signature-256"),
  });

  if (!result.accepted) {
    return NextResponse.json({ ok: false }, { status: result.status });
  }
  if (!result.persisted) {
    // Receipts not durable: ask Meta to redeliver (receipts are idempotent).
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  // Acknowledgement means "receipt stored", not "lead created".
  return NextResponse.json({ ok: true, received: result.received });
}
