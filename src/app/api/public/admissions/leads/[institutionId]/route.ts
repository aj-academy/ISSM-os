import { NextResponse } from "next/server";
import {
  WEBSITE_LEAD_API_MAX_BYTES,
  processWebsiteLeadApi,
} from "@/server/services/admissions/providers/website-api";

export const dynamic = "force-dynamic";

/**
 * Public Website Lead API.
 * Path: /api/public/admissions/leads/[institutionId]
 * Auth: X-ISSM-Lead-Key or Authorization: Bearer <api_key>
 * Never requires Supabase service-role credentials from the website.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ institutionId: string }> },
) {
  const { institutionId } = await context.params;
  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader ? Number(contentLengthHeader) : null;

  if (contentLength !== null && contentLength > WEBSITE_LEAD_API_MAX_BYTES) {
    return NextResponse.json({ ok: false, reason: "PAYLOAD_TOO_LARGE" }, { status: 413 });
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > WEBSITE_LEAD_API_MAX_BYTES) {
    return NextResponse.json({ ok: false, reason: "PAYLOAD_TOO_LARGE" }, { status: 413 });
  }
  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, reason: "MALFORMED" }, { status: 400 });
  }

  const auth = request.headers.get("authorization");
  const apiKey =
    request.headers.get("x-issm-lead-key")?.trim() ||
    (auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null);

  const clientIp =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    null;

  const response = await processWebsiteLeadApi({
    institutionId,
    apiKey,
    clientIp,
    contentLength,
    idempotencyKey: request.headers.get("idempotency-key"),
    payload,
  });

  return NextResponse.json(
    {
      ok: response.ok,
      result: response.result,
      leadId: response.leadId ?? undefined,
      reason: response.reason ?? undefined,
    },
    { status: response.status },
  );
}
