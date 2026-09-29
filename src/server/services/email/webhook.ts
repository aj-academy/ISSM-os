import "server-only";

import { getServerEnv, isServiceRoleConfigured } from "@/lib/env/server";
import { canApplyWebhookStatus, mapResendWebhookStatus } from "@/lib/notifications/delivery-states";
import { verifySvixSignature } from "@/lib/notifications/webhook";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { applyEmailJobDeliveryStatus } from "@/server/services/admissions/communications/jobs";

export function verifyResendWebhook(headers: Headers, payload: string) {
  const secret = getServerEnv().RESEND_WEBHOOK_SECRET;
  if (!secret) {
    return false;
  }
  const timestamp = headers.get("svix-timestamp") ?? "";
  const ageSeconds = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(Number(timestamp)) || ageSeconds > 300) {
    return false;
  }
  return verifySvixSignature({
    secret,
    payload,
    svixId: headers.get("svix-id") ?? "",
    svixTimestamp: timestamp,
    svixSignature: headers.get("svix-signature") ?? "",
  });
}

export async function applyResendWebhook(payload: {
  type?: string;
  data?: {
    email_id?: string;
    bounce?: { type?: string };
  };
}) {
  if (!isServiceRoleConfigured()) {
    return { applied: false, reason: "NOT_CONFIGURED" as const };
  }
  const next = mapResendWebhookStatus({
    type: payload.type ?? "",
    bounceType: payload.data?.bounce?.type,
  });
  const providerMessageId = payload.data?.email_id;
  if (!next || !providerMessageId) {
    return { applied: false, reason: "IGNORED" as const };
  }
  const supabase = createServiceRoleClient();
  const { data } = await supabase
    .from("email_deliveries")
    .select("id, status, provider_event_id")
    .eq("provider_message_id", providerMessageId)
    .maybeSingle();
  if (!data) {
    // Admissions communication emails share the Resend account but are tracked
    // on admission_communication_jobs, not email_deliveries.
    if (next !== "DELIVERED" && next !== "BOUNCED") {
      return { applied: false, reason: "NOT_FOUND" as const };
    }
    const outcome = await applyEmailJobDeliveryStatus({ providerMessageId, status: next });
    return outcome === "UPDATED"
      ? { applied: true, reason: "UPDATED" as const }
      : { applied: false, reason: "NOT_FOUND" as const };
  }
  if (!canApplyWebhookStatus(data.status, next)) {
    return { applied: false, reason: "NO_TRANSITION" as const };
  }
  const eventId = `${payload.type}:${providerMessageId}`;
  if (data.provider_event_id === eventId) {
    return { applied: false, reason: "DUPLICATE" as const };
  }
  const patch: Record<string, unknown> = {
    status: next,
    provider_event_id: eventId,
  };
  if (next === "DELIVERED") {
    patch.delivered_at = new Date().toISOString();
  }
  if (next === "BOUNCED") {
    patch.failed_at = new Date().toISOString();
    patch.last_error_code = "HARD_BOUNCE";
    patch.last_error_message = "Provider reported a hard bounce.";
    patch.next_attempt_at = null;
  }
  await supabase.from("email_deliveries").update(patch).eq("id", data.id);
  return { applied: true, reason: "UPDATED" as const };
}
