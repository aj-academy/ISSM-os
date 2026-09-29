import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import { updateJobDeliveryStatus } from "@/server/services/admissions/communications/jobs";
import { verifyWhatsAppWebhookChallenge } from "@/server/services/admissions/communications/whatsapp";
import { safeCommunicationErrorMessage } from "@/lib/admissions/communications/policy";
import { verifyMetaSignature } from "@/lib/admissions/integration-crypto";

export const dynamic = "force-dynamic";

const MAX_BYTES = 256 * 1024;

/**
 * Meta WhatsApp Cloud API webhook.
 * Path: /api/webhooks/admissions/whatsapp/[institutionId]
 * Challenge verification + delivery status updates. No secrets in responses.
 * Status callbacks must carry a valid X-Hub-Signature-256 for the institution's
 * app secret, and each status must belong to its configured phone number id.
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
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BYTES) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }
  const rawBody = await request.text();
  if (rawBody.length > MAX_BYTES) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }

  const { secrets, config } = await loadCommunicationChannelSecrets(institutionId, "WHATSAPP");
  const appSecret = secrets.app_secret ?? secrets.APP_SECRET ?? "";
  if (!verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256"), appSecret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const expectedPhoneNumberId =
    typeof config.phone_number_id === "string" ? config.phone_number_id : "";

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const statuses = extractWhatsAppStatuses(payload);
  for (const status of statuses) {
    if (!status.id) continue;
    if (!expectedPhoneNumberId || status.phoneNumberId !== expectedPhoneNumberId) continue;
    if (status.status === "delivered") {
      await updateJobDeliveryStatus({
        institutionId,
        providerMessageId: status.id,
        status: "DELIVERED",
      });
    } else if (status.status === "read") {
      await updateJobDeliveryStatus({
        institutionId,
        providerMessageId: status.id,
        status: "READ",
      });
    } else if (status.status === "failed") {
      await updateJobDeliveryStatus({
        institutionId,
        providerMessageId: status.id,
        status: "FAILED",
        errorCategory: "PROVIDER_ERROR",
        errorMessage: safeCommunicationErrorMessage(status.error ?? "WhatsApp delivery failed"),
      });
    }
  }

  return NextResponse.json({ ok: true });
}

function extractWhatsAppStatuses(
  payload: unknown,
): Array<{ id: string; status: string; phoneNumberId: string; error?: string }> {
  const out: Array<{ id: string; status: string; phoneNumberId: string; error?: string }> = [];
  if (!payload || typeof payload !== "object") return out;
  const entry = payload as {
    entry?: Array<{
      changes?: Array<{
        value?: {
          metadata?: { phone_number_id?: string };
          statuses?: Array<{
            id?: string;
            status?: string;
            errors?: Array<{ title?: string; message?: string }>;
          }>;
        };
      }>;
    }>;
  };
  for (const e of entry.entry ?? []) {
    for (const change of e.changes ?? []) {
      for (const status of change.value?.statuses ?? []) {
        if (!status.id || !status.status) continue;
        out.push({
          id: status.id,
          status: status.status,
          phoneNumberId: change.value?.metadata?.phone_number_id ?? "",
          error: status.errors?.[0]?.title ?? status.errors?.[0]?.message,
        });
      }
    }
  }
  return out;
}
