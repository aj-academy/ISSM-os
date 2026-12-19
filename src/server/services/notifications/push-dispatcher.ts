import "server-only";

import { logger } from "@/lib/logger/logger";
import {
  ISSM_V1_NOTIFICATION_EVENT_TYPES,
  PUSH_RATE_LIMIT_MAX_PER_HOUR,
  buildWebPushTemplatePayload,
  isWebPushEnabled,
  type IssmNotificationEventType,
} from "@/lib/notifications/v1-config";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  readVapidConfigFromEnv,
  sendWebPushMessage,
} from "@/server/services/notifications/web-push-crypto";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

export type PushDeliveryBatchSummary = {
  enabled: boolean;
  claimed: number;
  sent: number;
  expired: number;
  failed: number;
  skipped: number;
};

type ClaimedDeliveryRow = {
  id: string;
  institution_id: string;
  notification_id: string;
  subscription_id: string;
  user_id: string;
  attempt_count: number;
  max_attempts: number;
};

function isV1EventType(value: string | null | undefined): value is IssmNotificationEventType {
  return Boolean(
    value && (ISSM_V1_NOTIFICATION_EVENT_TYPES as readonly string[]).includes(value),
  );
}

export async function processPendingPushDeliveries(
  options: {
    limit?: number;
    service?: ServiceClient;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<PushDeliveryBatchSummary> {
  if (!isWebPushEnabled()) {
    return { enabled: false, claimed: 0, sent: 0, expired: 0, failed: 0, skipped: 0 };
  }
  const vapid = readVapidConfigFromEnv();
  if (!vapid) {
    return { enabled: false, claimed: 0, sent: 0, expired: 0, failed: 0, skipped: 0 };
  }

  const service = options.service ?? createServiceRoleClient();
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 50);

  const { data: claimedRows, error: claimErr } = await service.rpc("claim_push_deliveries", {
    p_limit: limit,
  });
  if (claimErr) {
    logger.error("claim_push_deliveries failed", { code: claimErr.code });
    return { enabled: true, claimed: 0, sent: 0, expired: 0, failed: 0, skipped: 0 };
  }

  const claimed = (Array.isArray(claimedRows) ? claimedRows : []) as ClaimedDeliveryRow[];
  if (claimed.length === 0) {
    return { enabled: true, claimed: 0, sent: 0, expired: 0, failed: 0, skipped: 0 };
  }

  let sent = 0;
  let expired = 0;
  let failed = 0;
  let skipped = 0;

  const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();

  for (const row of claimed) {
    const [{ data: sub }, { data: user }, { data: notif }] = await Promise.all([
      service
        .from("push_subscriptions")
        .select("id, user_id, institution_id, endpoint, p256dh, auth_secret, enabled, disabled_at, failure_count")
        .eq("id", row.subscription_id)
        .eq("user_id", row.user_id)
        .eq("institution_id", row.institution_id)
        .maybeSingle(),
      service
        .from("users")
        .select("id, status, institution_id")
        .eq("id", row.user_id)
        .eq("institution_id", row.institution_id)
        .maybeSingle(),
      service
        .from("notifications")
        .select("id, event_type, priority, read_at, expires_at, title, body_text")
        .eq("id", row.notification_id)
        .eq("user_id", row.user_id)
        .eq("institution_id", row.institution_id)
        .maybeSingle(),
    ]);

    if (
      !sub ||
      !sub.enabled ||
      sub.disabled_at !== null ||
      !user ||
      user.status !== "ACTIVE" ||
      !notif ||
      notif.read_at !== null ||
      (notif.expires_at && Date.parse(String(notif.expires_at)) <= Date.now())
    ) {
      await service
        .from("push_deliveries")
        .update({
          status: "SKIPPED",
          last_error_code: "STALE_OR_DISABLED",
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id);
      skipped += 1;
      continue;
    }

    // Per-user hourly push rate limit
    const { count: recentCount } = await service
      .from("push_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("user_id", row.user_id)
      .eq("status", "SENT")
      .gte("sent_at", oneHourAgo);

    if ((recentCount ?? 0) >= PUSH_RATE_LIMIT_MAX_PER_HOUR) {
      await service
        .from("push_deliveries")
        .update({
          status: "SKIPPED",
          last_error_code: "RATE_LIMITED",
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id);
      skipped += 1;
      continue;
    }

    const eventType = isV1EventType(notif.event_type) ? notif.event_type : "NEW_LEAD_RECEIVED";
    const pushPayload = buildWebPushTemplatePayload(eventType, String(notif.id));
    // NEW_LEAD_RECEIVED stores Added BY + source/vendor (no applicant PII) — prefer that on push.
    const storedTitle = String((notif as { title?: string | null }).title ?? "").trim();
    const storedBody = String((notif as { body_text?: string | null }).body_text ?? "").trim();
    const useStoredNewLeadCopy =
      eventType === "NEW_LEAD_RECEIVED" && Boolean(storedTitle) && Boolean(storedBody);
    const urgency =
      notif.priority === "URGENT" || notif.priority === "HIGH" ? "high" : "normal";

    const result = await sendWebPushMessage({
      subscription: {
        endpoint: String(sub.endpoint),
        p256dh: String(sub.p256dh),
        authSecret: String(sub.auth_secret),
      },
      payload: {
        appName: pushPayload.appName,
        title: useStoredNewLeadCopy ? storedTitle : pushPayload.title,
        body: useStoredNewLeadCopy ? storedBody : pushPayload.body,
        icon: pushPayload.icon,
        badge: pushPayload.badge,
        tag: pushPayload.tag,
        url: pushPayload.url,
      },
      vapid,
      urgency,
      topic: `n-${String(notif.id).slice(0, 24)}`,
      fetchImpl: options.fetchImpl,
    });

    const nowIso = new Date().toISOString();

    if (result.ok) {
      await Promise.all([
        service
          .from("push_deliveries")
          .update({
            status: "SENT",
            last_status_code: result.statusCode,
            last_error_code: null,
            sent_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", row.id),
        service
          .from("push_subscriptions")
          .update({
            last_seen_at: nowIso,
            failure_count: 0,
            last_error_code: null,
          })
          .eq("id", sub.id),
      ]);
      sent += 1;
      continue;
    }

    if (result.expired) {
      await Promise.all([
        service
          .from("push_deliveries")
          .update({
            status: "EXPIRED",
            last_status_code: result.statusCode,
            last_error_code: result.errorCode,
            updated_at: nowIso,
          })
          .eq("id", row.id),
        service
          .from("push_subscriptions")
          .update({
            enabled: false,
            disabled_at: nowIso,
            disabled_reason: result.statusCode === 404 ? "INVALID_404" : "EXPIRED_410",
            last_error_code: result.errorCode,
          })
          .eq("id", sub.id),
      ]);
      expired += 1;
      continue;
    }

    const nextAttemptDelaySec = 30 * 2 ** Math.max(row.attempt_count - 1, 0);
    const canRetry = result.retryable && row.attempt_count < row.max_attempts;
    const nextFailureCount = Number(sub.failure_count ?? 0) + 1;
    const disableSub = !result.retryable && nextFailureCount >= 5;

    await Promise.all([
      service
        .from("push_deliveries")
        .update({
          status: "FAILED",
          last_status_code: result.statusCode,
          last_error_code: result.errorCode,
          next_attempt_at: canRetry
            ? new Date(Date.now() + nextAttemptDelaySec * 1000).toISOString()
            : nowIso,
          updated_at: nowIso,
        })
        .eq("id", row.id),
      service
        .from("push_subscriptions")
        .update({
          failure_count: nextFailureCount,
          last_error_code: result.errorCode,
          ...(disableSub
            ? {
                enabled: false,
                disabled_at: nowIso,
                disabled_reason: "MAX_FAILURES",
              }
            : {}),
        })
        .eq("id", sub.id),
    ]);
    failed += 1;
  }

  return {
    enabled: true,
    claimed: claimed.length,
    sent,
    expired,
    failed,
    skipped,
  };
}
