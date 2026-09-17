import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { canManualRetry, isTerminalSuccess } from "@/lib/notifications/recipients";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { isServiceRoleConfigured } from "@/lib/env/server";
import type { DeliveryMonitorSummary, EmailDeliveryAdminRow, EmailDeliveryStatus } from "@/types/notifications";

export async function listDeliveryMonitor(): Promise<DeliveryMonitorSummary[]> {
  await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data: events, error } = await supabase
    .from("notification_events")
    .select("id, event_key, recipient_count, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  const rows = events ?? [];
  if (rows.length === 0) return [];
  const { data: deliveries, error: deliveryError } = await supabase
    .from("email_deliveries")
    .select("event_id, status")
    .in("event_id", rows.map((row) => row.id));
  if (deliveryError) {
    throw new AppError("INTERNAL_ERROR");
  }
  return rows.map((event) => {
    const related = (deliveries ?? []).filter((row) => row.event_id === event.id);
    return {
      eventId: event.id,
      eventKey: event.event_key,
      recipientCount: event.recipient_count,
      queued: related.filter((row) => row.status === "QUEUED" || row.status === "PROCESSING").length,
      accepted: related.filter((row) => row.status === "PROVIDER_ACCEPTED").length,
      delivered: related.filter((row) => row.status === "DELIVERED").length,
      failed: related.filter((row) => row.status === "FAILED").length,
      bounced: related.filter((row) => row.status === "BOUNCED").length,
      createdAt: event.created_at,
    };
  });
}

export async function listFailedDeliveries(): Promise<EmailDeliveryAdminRow[]> {
  await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("email_deliveries")
    .select("id, event_id, to_email, template_key, status, attempt_count, last_error_code, last_error_message, created_at, notification_events(event_key)")
    .in("status", ["FAILED", "BOUNCED"])
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => {
    const event = row.notification_events as { event_key?: string } | { event_key?: string }[] | null;
    const eventKey = Array.isArray(event) ? event[0]?.event_key : event?.event_key;
    return {
      id: row.id,
      eventId: row.event_id,
      eventKey: eventKey ?? "UNKNOWN",
      toEmail: row.to_email,
      templateKey: row.template_key,
      status: row.status as EmailDeliveryStatus,
      attemptCount: row.attempt_count,
      lastErrorCode: row.last_error_code,
      lastErrorMessage: row.last_error_message,
      createdAt: row.created_at,
    };
  });
}

export async function retryFailedDelivery(id: string) {
  const session = await requireAcademicAdmin();
  if (!isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Privileged database access is not configured.");
  }
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("email_deliveries")
    .select("id, status, attempt_count, max_attempts, institution_id")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Delivery was not found.");
  }
  if (isTerminalSuccess(data.status) || data.status === "BOUNCED" || data.status === "SKIPPED" || data.status === "PROCESSING") {
    throw new AppError("VALIDATION_ERROR", "This delivery cannot be retried.");
  }
  if (!canManualRetry(data.status)) {
    throw new AppError("VALIDATION_ERROR", "This delivery cannot be retried.");
  }
  const { data: updated, error: updateError } = await supabase
    .from("email_deliveries")
    .update({
      status: "QUEUED",
      next_attempt_at: new Date().toISOString(),
      attempt_count: Math.min(data.attempt_count, Math.max(0, data.max_attempts - 1)),
      last_error_code: null,
      last_error_message: null,
      failed_at: null,
    })
    .eq("id", id)
    .eq("status", "FAILED")
    .select("id")
    .maybeSingle();
  if (updateError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!updated) {
    throw new AppError("CONFLICT", "This delivery cannot be retried.");
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "EMAIL_RETRY_REQUESTED",
    entityType: "EMAIL_DELIVERY",
    entityId: id,
    after: { status: "QUEUED" },
  });
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "EMAIL_DELIVERY_ADMIN_ACTION",
    entityType: "EMAIL_DELIVERY",
    entityId: id,
    after: { action: "RETRY" },
  });
}
