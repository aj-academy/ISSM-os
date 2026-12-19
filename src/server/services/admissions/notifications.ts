import "server-only";

import { randomUUID } from "node:crypto";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  canCreateAdmissionsNotification,
  validateCreateAdmissionsNotificationInput,
  type AdmissionsNotificationAudience,
  type AdmissionsNotificationPriority,
  type AdmissionsNotificationRecipientOption,
  type SentAdmissionsNotificationItem,
} from "@/lib/admissions/admissions-notifications";
import { DEFAULT_NOTIFICATION_TTL_DAYS } from "@/lib/notifications/v1-config";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createServiceRoleClient, isServiceRoleConfigured } from "@/server/db/service-role-client";
import { sanitizeNotificationText } from "@/server/services/notifications/sanitize-notification-text";
import { broadcastUserRealtimeSignal } from "@/server/services/notifications/service";

const SOURCE_ENTITY_TYPE = "ADMISSIONS_ANNOUNCEMENT";
const EVENT_KEY = "ANNOUNCEMENT_PUBLISHED";

type StaffDirectoryRow = {
  user_id: string;
  role_code: string;
  users:
    | { id: string; full_name: string | null; email: string | null; status: string; data_class?: string | null }
    | Array<{ id: string; full_name: string | null; email: string | null; status: string; data_class?: string | null }>
    | null;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function normalizeDataClass(value: string | null | undefined): "REAL" | "TEST" | "UNKNOWN" {
  const norm = String(value ?? "").trim().toUpperCase();
  if (norm === "REAL" || norm === "TEST") return norm;
  return "UNKNOWN";
}

function requireConfigured() {
  if (!isPublicSupabaseConfigured() || !isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Notification service is not configured.");
  }
}

async function requireAdmissionsNotificationSender() {
  const ctx = await requireAdmissionsUser();
  if (!canCreateAdmissionsNotification(ctx.admissionsRole)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Admissions Admins and Managers can create and send notifications.",
    );
  }
  return ctx;
}

async function resolveActiveAdmissionsStaff(
  institutionId: string,
  actorDataClass: "REAL" | "TEST" | "UNKNOWN",
): Promise<AdmissionsNotificationRecipientOption[]> {
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admissions_staff_memberships")
    .select(
      "user_id, role_code, users!admissions_staff_memberships_user_id_fkey!inner ( id, full_name, email, status, data_class )",
    )
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE");

  if (error) {
    logger.error("Admissions notification staff lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Could not load Admissions staff directory.");
  }

  const out: AdmissionsNotificationRecipientOption[] = [];
  const seen = new Set<string>();
  for (const row of (data ?? []) as StaffDirectoryRow[]) {
    const user = one(row.users);
    if (!user || user.status !== "ACTIVE") continue;
    const recipientClass = normalizeDataClass(user.data_class);
    // Strict TEST/REAL isolation: TEST actors only notify TEST staff; REAL/UNKNOWN actors never notify TEST staff.
    if (actorDataClass === "TEST" && recipientClass !== "TEST") continue;
    if (actorDataClass !== "TEST" && recipientClass === "TEST") continue;
    if (seen.has(user.id)) continue;
    seen.add(user.id);
    out.push({
      userId: user.id,
      fullName: (user.full_name ?? "").trim() || (user.email ?? "Staff"),
      email: (user.email ?? "").trim(),
      roleCode: String(row.role_code ?? ""),
    });
  }

  return out.sort((a, b) => a.fullName.localeCompare(b.fullName));
}

async function resolveScopeIdForActor(
  institutionId: string,
  actorUserId: string,
  actorDataClass: "REAL" | "TEST" | "UNKNOWN",
): Promise<string | null> {
  const service = createServiceRoleClient();
  const targetKind = actorDataClass === "TEST" ? "TEST" : "REAL";
  const query =
    actorDataClass === "UNKNOWN"
      ? service
          .from("data_scopes")
          .select("id")
          .eq("institution_id", institutionId)
          .eq("kind", "REAL")
          .limit(1)
      : service
          .from("data_scopes")
          .select("id, data_scope_memberships!inner(user_id)")
          .eq("institution_id", institutionId)
          .eq("kind", targetKind)
          .eq("data_scope_memberships.user_id", actorUserId)
          .limit(1);

  const { data, error } = await query;
  if (error || !Array.isArray(data) || data.length === 0) {
    return null;
  }
  const id = (data[0] as { id?: string } | undefined)?.id;
  return id ? String(id) : null;
}

export async function listAdmissionsNotificationRecipients(): Promise<
  AdmissionsNotificationRecipientOption[]
> {
  if (!isPublicSupabaseConfigured() || !isServiceRoleConfigured()) return [];
  const ctx = await requireAdmissionsNotificationSender();
  const actorDataClass = normalizeDataClass(ctx.session.dataClass);
  return resolveActiveAdmissionsStaff(ctx.session.user.institution_id, actorDataClass);
}

export async function createAdmissionsNotification(rawInput: {
  title?: unknown;
  message?: unknown;
  priority?: unknown;
  audience?: unknown;
  recipientUserIds?: unknown;
  ctaPath?: unknown;
}): Promise<{ eventId: string; recipientCount: number }> {
  requireConfigured();
  const ctx = await requireAdmissionsNotificationSender();

  const validated = validateCreateAdmissionsNotificationInput(rawInput);
  if (!validated.ok) {
    throw new AppError("VALIDATION_ERROR", validated.error);
  }

  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  const actorDataClass = normalizeDataClass(ctx.session.dataClass);
  const staff = await resolveActiveAdmissionsStaff(institutionId, actorDataClass);

  const selectedSet = new Set(validated.data.recipientUserIds);
  const matchingRecipients = staff.filter((member) => {
    switch (validated.data.audience) {
      case "ALL_STAFF":
        return true;
      case "COUNSELLORS":
        return member.roleCode === "COUNSELLOR";
      case "MANAGERS":
        return member.roleCode === "ADMISSIONS_ADMIN" || member.roleCode === "ADMISSIONS_MANAGER";
      case "SELECTED":
        return selectedSet.has(member.userId);
      default:
        return false;
    }
  });

  // Always include the sender if they targeted ALL_STAFF or MANAGERS and are not in admissions_staff_memberships (e.g., Super Admin / Module Admin).
  const recipientIds = Array.from(new Set(matchingRecipients.map((m) => m.userId)));
  if (recipientIds.length === 0) {
    throw new AppError(
      "CONFLICT",
      "No active Admissions staff matched the selected audience.",
    );
  }

  const safeTitle = sanitizeNotificationText(validated.data.title, 120);
  const safeBody = sanitizeNotificationText(validated.data.message, 1500);
  const importance =
    validated.data.priority === "HIGH" || validated.data.priority === "URGENT"
      ? "IMPORTANT"
      : "NORMAL";
  const scopeId = await resolveScopeIdForActor(institutionId, actorUserId, actorDataClass);
  const sourceEntityId = randomUUID();
  const expiresAt = new Date(
    Date.now() + DEFAULT_NOTIFICATION_TTL_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  const service = createServiceRoleClient();
  const eventPayload: Record<string, unknown> = {
    institution_id: institutionId,
    event_key: EVENT_KEY,
    source_entity_type: SOURCE_ENTITY_TYPE,
    source_entity_id: sourceEntityId,
    actor_user_id: actorUserId,
    title: safeTitle,
    body_text: safeBody,
    cta_path: validated.data.ctaPath,
    importance,
    email_requested: false,
    recipient_count: recipientIds.length,
    status: "FANNED_OUT",
    metadata: {
      audience: validated.data.audience,
      priority: validated.data.priority,
      senderName: ctx.session.user.full_name || ctx.session.user.email || "Admissions Admin",
      senderRole: ctx.admissionsRole,
    },
  };
  if (scopeId) eventPayload.scope_id = scopeId;

  const { data: eventRow, error: eventError } = await service
    .from("notification_events")
    .insert(eventPayload)
    .select("id")
    .single();

  if (eventError || !eventRow?.id) {
    logger.error("Admissions notification event insert failed", {
      code: eventError?.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR", "Could not create notification.");
  }

  const eventId = String(eventRow.id);
  const notificationRows = recipientIds.map((userId) => {
    const row: Record<string, unknown> = {
      institution_id: institutionId,
      event_id: eventId,
      user_id: userId,
      title: safeTitle,
      body_text: safeBody,
      cta_path: validated.data.ctaPath,
      importance,
      event_type: EVENT_KEY,
      category: "ADMISSIONS_STATUS",
      priority: validated.data.priority,
      target_type: null,
      target_id: null,
      expires_at: expiresAt,
    };
    if (scopeId) row.scope_id = scopeId;
    return row;
  });

  const { error: insertError } = await service.from("notifications").insert(notificationRows);
  if (insertError) {
    logger.error("Admissions notification fanout insert failed", {
      code: insertError.code,
      eventId,
    });
    await service
      .from("notification_events")
      .update({ status: "FAILED" })
      .eq("id", eventId);
    throw new AppError("INTERNAL_ERROR", "Could not deliver notifications to recipients.");
  }

  // Best-effort realtime bell wakeup for recipients.
  await Promise.allSettled(
    recipientIds.map((userId) =>
      broadcastUserRealtimeSignal(service, {
        institutionId,
        userId,
        event: "notification.created",
        payload: {
          notificationId: eventId,
          eventType: EVENT_KEY,
          priority: validated.data.priority,
        },
      }),
    ),
  );

  return { eventId, recipientCount: recipientIds.length };
}

export async function listSentAdmissionsNotifications(
  limit = 30,
): Promise<SentAdmissionsNotificationItem[]> {
  if (!isPublicSupabaseConfigured() || !isServiceRoleConfigured()) return [];
  const ctx = await requireAdmissionsNotificationSender();
  const institutionId = ctx.session.user.institution_id;
  const actorDataClass = normalizeDataClass(ctx.session.dataClass);
  const clamped = Math.max(1, Math.min(Math.trunc(limit) || 30, 100));

  const service = createServiceRoleClient();
  let eventQuery = service
    .from("notification_events")
    .select(
      "id, title, body_text, cta_path, importance, recipient_count, metadata, created_at, scope_id",
    )
    .eq("institution_id", institutionId)
    .eq("source_entity_type", SOURCE_ENTITY_TYPE)
    .order("created_at", { ascending: false })
    .limit(clamped);

  if (actorDataClass === "TEST") {
    const scopeId = await resolveScopeIdForActor(institutionId, ctx.session.user.id, "TEST");
    if (!scopeId) return [];
    eventQuery = eventQuery.eq("scope_id", scopeId);
  }

  const { data: events, error } = await eventQuery;
  if (error) {
    logger.error("Admissions sent notifications list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Could not load sent notifications.");
  }

  const eventRows = (events ?? []) as Array<{
    id: string;
    title: string;
    body_text: string;
    cta_path: string | null;
    importance: string;
    recipient_count: number;
    metadata: Record<string, unknown> | null;
    created_at: string;
  }>;

  if (eventRows.length === 0) return [];

  const eventIds = eventRows.map((row) => row.id);
  const { data: deliveries } = await service
    .from("notifications")
    .select("event_id, read_at")
    .eq("institution_id", institutionId)
    .in("event_id", eventIds);

  const countsByEvent = new Map<string, { delivered: number; read: number }>();
  for (const row of (deliveries ?? []) as Array<{ event_id: string; read_at: string | null }>) {
    const cur = countsByEvent.get(row.event_id) ?? { delivered: 0, read: 0 };
    cur.delivered += 1;
    if (row.read_at) cur.read += 1;
    countsByEvent.set(row.event_id, cur);
  }

  return eventRows.map((row) => {
    const meta = row.metadata ?? {};
    const stats = countsByEvent.get(row.id) ?? {
      delivered: row.recipient_count ?? 0,
      read: 0,
    };
    const priorityRaw = String(meta.priority ?? "").toUpperCase();
    const priority: AdmissionsNotificationPriority =
      priorityRaw === "URGENT" || priorityRaw === "HIGH" || priorityRaw === "NORMAL"
        ? priorityRaw
        : row.importance === "IMPORTANT"
          ? "HIGH"
          : "NORMAL";
    const audienceRaw = String(meta.audience ?? "").toUpperCase();
    const audience: AdmissionsNotificationAudience =
      audienceRaw === "ALL_STAFF" ||
      audienceRaw === "COUNSELLORS" ||
      audienceRaw === "MANAGERS" ||
      audienceRaw === "SELECTED"
        ? audienceRaw
        : "ALL_STAFF";
    return {
      eventId: row.id,
      title: row.title,
      bodyText: row.body_text,
      priority,
      audience,
      ctaPath: row.cta_path ?? "/admissions/notifications",
      senderName: String(meta.senderName ?? "Admissions Admin"),
      createdAt: row.created_at,
      recipientCount: row.recipient_count ?? stats.delivered,
      deliveredCount: stats.delivered,
      readCount: stats.read,
      unreadCount: Math.max(0, stats.delivered - stats.read),
    };
  });
}
