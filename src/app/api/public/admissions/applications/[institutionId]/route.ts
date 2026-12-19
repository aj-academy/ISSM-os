import { NextResponse } from "next/server";
import {
  WEBSITE_APPLICATION_API_MAX_BYTES,
  processWebsiteApplicationApi,
} from "@/server/services/admissions/providers/website-application-api";

export const dynamic = "force-dynamic";

/**
 * Public Website Application Intake API.
 * Path: /api/public/admissions/applications/[institutionId]
 * Auth: X-ISSM-Application-Key or X-ISSM-Lead-Key or Authorization: Bearer <api_key>
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ institutionId: string }> },
) {
  const { institutionId } = await context.params;
  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader ? Number(contentLengthHeader) : null;

  if (contentLength !== null && contentLength > WEBSITE_APPLICATION_API_MAX_BYTES) {
    return NextResponse.json({ ok: false, reason: "PAYLOAD_TOO_LARGE" }, { status: 413 });
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > WEBSITE_APPLICATION_API_MAX_BYTES) {
    return NextResponse.json({ ok: false, reason: "PAYLOAD_TOO_LARGE" }, { status: 413 });
  }

  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("bad");
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, reason: "MALFORMED" }, { status: 400 });
  }

  const auth = request.headers.get("authorization");
  const apiKey =
    request.headers.get("x-issm-application-key")?.trim() ||
    request.headers.get("x-issm-lead-key")?.trim() ||
    (auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null);

  const clientIp =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    null;

  const response = await processWebsiteApplicationApi({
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
      applicationId: response.applicationId ?? undefined,
      applicationNumber: response.applicationNumber ?? undefined,
      applicantId: response.applicantId ?? undefined,
      linkedLeadId: response.linkedLeadId ?? undefined,
      linkedLeadNumber: response.linkedLeadNumber ?? undefined,
      paymentVerified: response.paymentVerified ?? undefined,
      paymentStatus: response.paymentStatus ?? undefined,
      paymentReference: response.paymentReference ?? undefined,
      reason: response.reason ?? undefined,
    },
    { status: response.status },
  );
}
