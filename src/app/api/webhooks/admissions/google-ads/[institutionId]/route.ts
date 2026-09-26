import { NextResponse } from "next/server";
import { processGoogleAdsLeadForm } from "@/server/services/admissions/providers/google-ads";

export const dynamic = "force-dynamic";

const MAX_BYTES = 128 * 1024;

/**
 * Google Ads Lead Form inbound webhook.
 * Path: /api/webhooks/admissions/google-ads/[institutionId]
 * Auth: Bearer <webhook_key> or X-ISSM-Webhook-Key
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
    const status = result.error === "Invalid authentication." ? 401 : 400;
    return NextResponse.json({ ok: false }, { status });
  }

  return NextResponse.json({
    ok: true,
    result: result.result?.result,
    leadId: result.result?.leadId ?? result.result?.existingLeadId ?? null,
  });
}
