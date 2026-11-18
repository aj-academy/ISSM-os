import "server-only";

import { logger } from "@/lib/logger/logger";
import {
  DEFAULT_NOTIFICATION_TTL_DAYS,
  MANDATORY_IN_APP_CATEGORIES,
  categoryForEventType,
  defaultPriorityForEventType,
  isCriticalNotificationPriority,
  isNotificationsEnabled,
  isSafeRelativeAppPath,
  isWebPushEnabled,
  realtimeTopicForUser,
  safePushCopyForEvent,
  sanitizeNotificationText,
  type IssmNotificationEventType,
  type NotificationCategory,
  type NotificationPriority,
  type NotificationTargetType,
} from "@/lib/notifications/v1-config";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { readVapidConfigFromEnv } from "@/server/services/notifications/web-push-crypto";

export type DispatchNotificationInput = {
  institutionId: string;
  eventType: IssmNotificationEventType;
  sourceEntityType: string;
  sourceEntityId: string;
  recipientUserIds: string[];
  title: string;
  bodyText: string;
  ctaPath: string;
  targetType: NotificationTargetType;
  targetId: string | null;
  dedupeKey: string;
  actorUserId?: string | null;
  priority?: NotificationPriority;
  category?: NotificationCategory;
  metadata?: Record<string, unknown>;
  /** Require each recipient to hold active Admissions access in the institution. */
  requireAdmissionsScope?: boolean;
  /** Optional TTL in days for retention cleanup (defaults to 90 days). */
  ttlDays?: number;
};

export type DispatchNotificationResult = {
  skipped: boolean;
  reason?: string;
  eventId?: string;
  createdNotificationCount: number;
  queuedPushCount: number;
  realtimeSentCount: number;
};

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_PATTERN.test(value));
}

async function resolveActiveInstitutionRecipients(
  service: ServiceClient,
  institutionId: string,
  candidateIds: string[],
  requireAdmissionsScope: boolean,
): Promise<string[]> {
  const uniqueIds = [...new Set(candidateIds.filter((id) => isUuid(id)))];
  if (uniqueIds.length === 0) return [];

  const { data: activeUsers, error } = await service
    .from("users")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("id", uniqueIds);

  if (error || !activeUsers || activeUsers.length === 0) {
    return [];
  }

  const activeUserIds = activeUsers.map((row) => String(row.id));
  if (!requireAdmissionsScope) {
    return activeUserIds;
  }

  const [{ data: staffRows }, { data: moduleAdminRows }, { data: globalRoleRows }] =
    await Promise.all([
      service
        .from("admissions_staff_memberships")
        .select("user_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .in("user_id", activeUserIds),
      service
        .from("user_module_roles")
        .select("user_id")
        .eq("institution_id", institutionId)
        .eq("module_code", "ADMISSIONS")
        .eq("role_code", "MODULE_ADMIN")
        .eq("status", "ACTIVE")
        .in("user_id", activeUserIds),
      service
        .from("user_roles")
        .select("user_id, roles!inner(code)")
        .eq("status", "ACTIVE")
        .in("user_id", activeUserIds),
    ]);

  const authorized = new Set<string>();
  for (const row of staffRows ?? []) {
    authorized.add(String(row.user_id));
  }
  for (const row of moduleAdminRows ?? []) {
    authorized.add(String(row.user_id));
  }
  for (const row of globalRoleRows ?? []) {
    const roleObj = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    const code = (roleObj as { code?: string } | null)?.code;
    if (code === "GLOBAL_SUPER_ADMIN" || code === "SUPER_ADMIN") {
      authorized.add(String(row.user_id));
    }
  }

  return activeUserIds.filter((id) => authorized.has(id));
}

export async function broadcastUserRealtimeSignal(
  service: ServiceClient,
  input: {
    institutionId: string;
    userId: string;
    event: "notification.created" | "notification.read";
    payload: Record<string, unknown>;
  },
): Promise<boolean> {
  try {
    const topic = realtimeTopicForUser(input.institutionId, input.userId);
    const channel = service.channel(topic, { config: { private: true } });
    const result = await channel.httpSend(input.event, input.payload);
    await service.removeChannel(channel).catch(() => {});
    return Boolean(result);
  } catch {
    return false;
  }
}

/**
 * Centralized server-side notification dispatcher.
 * All ISSM notifications originate from verified server/worker events through this service.
 * Never throws on Realtime or Web Push errors so core business mutations remain reliable.
 */
export async function dispatchNotificationEvent(
  input: DispatchNotificationInput,
  options: { service?: ServiceClient } = {},
): Promise<DispatchNotificationResult> {
  if (!isNotificationsEnabled()) {
    return {
      skipped: true,
      reason: "FEATURE_DISABLED",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  if (!isUuid(input.institutionId) || !isUuid(input.sourceEntityId)) {
    return {
      skipped: true,
      reason: "INVALID_SCOPE",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  const service = options.service ?? createServiceRoleClient();
  const recipients = await resolveActiveInstitutionRecipients(
    service,
    input.institutionId,
    input.recipientUserIds,
    input.requireAdmissionsScope !== false,
  );

  if (recipients.length === 0) {
    return {
      skipped: true,
      reason: "NO_ELIGIBLE_RECIPIENTS",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  const category = input.category ?? categoryForEventType(input.eventType);
  const priority = input.priority ?? defaultPriorityForEventType(input.eventType);
  const importance = isCriticalNotificationPriority(priority) ? "IMPORTANT" : "NORMAL";
  const safeTitle = sanitizeNotificationText(input.title, 120);
  const safeBody = sanitizeNotificationText(input.bodyText, 240);
  const safeCta = isSafeRelativeAppPath(input.ctaPath) ? input.ctaPath : "/admissions/notifications";
  const ttlDays = Math.max(1, Math.min(input.ttlDays ?? DEFAULT_NOTIFICATION_TTL_DAYS, 365));
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  const mandatoryInApp = MANDATORY_IN_APP_CATEGORIES.has(category);

  // Load user category preferences. Missing row = defaults (all enabled).
  const { data: prefRows } = await service
    .from("notification_preferences")
    .select("user_id, in_app_enabled, push_enabled, non_critical_enabled")
    .eq("institution_id", input.institutionId)
    .eq("category", category)
    .in("user_id", recipients);

  const prefMap = new Map<
    string,
    { inApp: boolean; push: boolean; nonCritical: boolean }
  >();
  for (const row of prefRows ?? []) {
    prefMap.set(String(row.user_id), {
      inApp: row.in_app_enabled !== false,
      push: row.push_enabled !== false,
      nonCritical: row.non_critical_enabled !== false,
    });
  }

  const eligibleInApp: string[] = [];
  const eligiblePush = new Set<string>();
  const isCritical = isCriticalNotificationPriority(priority);

  for (const userId of recipients) {
    const pref = prefMap.get(userId) ?? {
      inApp: true,
      push: true,
      nonCritical: true,
    };
    const allowByCriticality = isCritical || pref.nonCritical;
    const allowInApp = mandatoryInApp || (pref.inApp && allowByCriticality);
    if (allowInApp) {
      eligibleInApp.push(userId);
    }
    if (pref.push && allowByCriticality) {
      eligiblePush.add(userId);
    }
  }

  if (eligibleInApp.length === 0) {
    return {
      skipped: true,
      reason: "SUPPRESSED_BY_PREFERENCE",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  // Idempotent event record
  const eventDedupeKey = `${input.eventType}:${input.dedupeKey}`;
  const { data: existingEvent } = await service
    .from("notification_events")
    .select("id")
    .eq("institution_id", input.institutionId)
    .eq("dedupe_key", eventDedupeKey)
    .maybeSingle();

  let eventId = existingEvent?.id ? String(existingEvent.id) : null;
  if (!eventId) {
    const { data: insertedEvent, error: eventErr } = await service
      .from("notification_events")
      .insert({
        institution_id: input.institutionId,
        event_key: input.eventType,
        source_entity_type: input.sourceEntityType,
        source_entity_id: input.sourceEntityId,
        actor_user_id: isUuid(input.actorUserId) ? input.actorUserId : null,
        title: safeTitle,
        body_text: safeBody,
        cta_path: safeCta,
        importance,
        email_requested: false,
        recipient_count: eligibleInApp.length,
        metadata: input.metadata ?? {},
        status: "FANNED_OUT",
        dedupe_key: eventDedupeKey,
      })
      .select("id")
      .maybeSingle();

    if (eventErr) {
      if (eventErr.code === "23505") {
        const { data: raced } = await service
          .from("notification_events")
          .select("id")
          .eq("institution_id", input.institutionId)
          .eq("dedupe_key", eventDedupeKey)
          .maybeSingle();
        eventId = raced?.id ? String(raced.id) : null;
      } else {
        logger.error("Notification event insert failed", {
          code: eventErr.code,
          eventType: input.eventType,
        });
      }
    } else if (insertedEvent?.id) {
      eventId = String(insertedEvent.id);
    }
  }

  if (!eventId) {
    return {
      skipped: false,
      reason: "EVENT_PERSIST_FAILED",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  // Insert in-app notification rows idempotently per (institution_id, user_id, dedupe_key).
  const rowsToInsert = eligibleInApp.map((userId) => ({
    institution_id: input.institutionId,
    event_id: eventId!,
    user_id: userId,
    title: safeTitle,
    body_text: safeBody,
    cta_path: safeCta,
    importance,
    event_type: input.eventType,
    category,
    priority,
    target_type: input.targetType,
    target_id: isUuid(input.targetId) ? input.targetId : null,
    dedupe_key: eventDedupeKey,
    expires_at: expiresAt,
  }));

  const { data: createdRows, error: notifErr } = await service
    .from("notifications")
    .upsert(rowsToInsert, {
      onConflict: "institution_id,user_id,dedupe_key",
      ignoreDuplicates: true,
    })
    .select("id, user_id, created_at");

  if (notifErr) {
    logger.error("Notification rows insert failed", {
      code: notifErr.code,
      eventType: input.eventType,
    });
    return {
      skipped: false,
      eventId,
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  const inserted = (createdRows ?? []) as Array<{
    id: string;
    user_id: string;
    created_at: string;
  }>;

  if (inserted.length === 0) {
    // Already created for all recipients by an earlier idempotent call.
    return {
      skipped: false,
      eventId,
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    };
  }

  // Emit minimal private Realtime broadcast payloads (no PII).
  let realtimeSentCount = 0;
  await Promise.all(
    inserted.map(async (row) => {
      const ok = await broadcastUserRealtimeSignal(service, {
        institutionId: input.institutionId,
        userId: row.user_id,
        event: "notification.created",
        payload: {
          id: row.id,
          eventType: input.eventType,
          priority,
          createdAt: row.created_at,
        },
      });
      if (ok) realtimeSentCount += 1;
    }),
  );

  // Queue Web Push deliveries if Web Push is enabled & configured.
  // A push queue failure NEVER deletes or invalidates stored in-app notifications.
  let queuedPushCount = 0;
  if (isWebPushEnabled() && readVapidConfigFromEnv()) {
    const pushUserIds = inserted
      .map((row) => row.user_id)
      .filter((uid) => eligiblePush.has(uid));

    if (pushUserIds.length > 0) {
      try {
        const { data: subs } = await service
          .from("push_subscriptions")
          .select("id, user_id")
          .eq("institution_id", input.institutionId)
          .eq("enabled", true)
          .is("disabled_at", null)
          .in("user_id", pushUserIds);

        if (subs && subs.length > 0) {
          const notifByUser = new Map(inserted.map((row) => [row.user_id, row.id]));
          const pushRows = subs
            .map((sub) => {
              const notificationId = notifByUser.get(String(sub.user_id));
              if (!notificationId) return null;
              return {
                institution_id: input.institutionId,
                notification_id: notificationId,
                subscription_id: String(sub.id),
                user_id: String(sub.user_id),
                status: "QUEUED",
                dedupe_key: `push:${notificationId}:${sub.id}`,
                attempt_count: 0,
                max_attempts: 3,
                next_attempt_at: new Date().toISOString(),
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);

          if (pushRows.length > 0) {
            const { data: queuedRows } = await service
              .from("push_deliveries")
              .upsert(pushRows, {
                onConflict: "dedupe_key",
                ignoreDuplicates: true,
              })
              .select("id");
            queuedPushCount = queuedRows?.length ?? 0;
          }
        }
      } catch {
        logger.warn("Push delivery enqueue failed safely", {
          eventType: input.eventType,
        });
      }
    }
  }

  return {
    skipped: false,
    eventId,
    createdNotificationCount: inserted.length,
    queuedPushCount,
    realtimeSentCount,
  };
}

export { safePushCopyForEvent };
