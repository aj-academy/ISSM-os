import { NextResponse } from "next/server";
import { processGoogleAdsLeadForm } from "@/server/services/admissions/providers/google-ads";

export const dynamic = "force-dynamic";

const MAX_BYTES = 128 * 1024;

/**
 * Google Ads Lead Form inbound webhook.
 * Path: /api/webhooks/admissions/google-ads/[institutionId]
 * Auth: body `google_key` (Google Ads lead form webhook key); legacy
 * Bearer <webhook_key> / X-ISSM-Webhook-Key for custom relays.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ institutionId: string }> },
) {
  const { institutionId } = await context.params;
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BYTES) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }

  let payload: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > MAX_BYTES) {
      return NextResponse.json({ ok: false }, { status: 413 });
    }
    payload = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, reason: "MALFORMED" }, { status: 400 });
  }

  const result = await processGoogleAdsLeadForm({
    institutionId,
    authHeader: request.headers.get("authorization"),
    webhookKeyHeader: request.headers.get("x-issm-webhook-key"),
    payload,
  });

  if (!result.accepted) {
    return NextResponse.json(
      result.status === 400 ? { ok: false, reason: result.error } : { ok: false },
      { status: result.status },
    );
  }
  if (!result.persisted) {
    // Receipt not durable: a non-2xx makes Google redeliver the lead.
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  // Acknowledgement means "receipt stored"; lead creation is tracked on the receipt.
  return NextResponse.json({ ok: true });
}
