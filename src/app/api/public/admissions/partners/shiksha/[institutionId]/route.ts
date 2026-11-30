import { NextResponse } from "next/server";
import {
  SHIKSHA_LEAD_API_MAX_BYTES,
  processShikshaLeadApi,
} from "@/server/services/admissions/providers/shiksha";
import { SHIKSHA_LEAD_CONTRACT_VERSION } from "@/lib/admissions/shiksha-normalize";

export const dynamic = "force-dynamic";

/**
 * Public Shiksha partner Lead API (PROPOSED contract).
 * Path: /api/public/admissions/partners/shiksha/[institutionId]
 * Auth: X-ISSM-Lead-Key or Authorization: Bearer <api_key>
 * Never requires Supabase service-role credentials from the partner.
 *
 * Institution identity is the path parameter. The API key must belong to that
 * institution's enabled SHIKSHA integration. Body fields cannot override tenant.
 * Source is forced server-side to SHIKSHA.
 *
 * Intended Production URL (after deploy + enablement):
 *   https://one.issm.in/api/public/admissions/partners/shiksha/{institutionId}
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ institutionId: string }> },
) {
  const { institutionId } = await context.params;
  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader ? Number(contentLengthHeader) : null;

  if (contentLength !== null && contentLength > SHIKSHA_LEAD_API_MAX_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        reason: "PAYLOAD_TOO_LARGE",
        contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
      },
      { status: 413 },
    );
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > SHIKSHA_LEAD_API_MAX_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        reason: "PAYLOAD_TOO_LARGE",
        contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
      },
      { status: 413 },
    );
  }
  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        reason: "MALFORMED",
        contract_version: SHIKSHA_LEAD_CONTRACT_VERSION,
      },
      { status: 400 },
    );
  }

  const auth = request.headers.get("authorization");
  const apiKey =
    request.headers.get("x-issm-lead-key")?.trim() ||
    (auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null);

  const clientIp =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    null;

  const response = await processShikshaLeadApi({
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
      // CREATED may include leadId; DUPLICATE never discloses existing CRM ids.
      leadId: response.leadId ?? undefined,
      reason: response.reason ?? undefined,
      contract_version: response.contract_version ?? SHIKSHA_LEAD_CONTRACT_VERSION,
      success: response.success,
      receipt_id: response.receipt_id,
      ack_status: response.ack_status,
      message: response.message,
    },
    { status: response.status },
  );
}
