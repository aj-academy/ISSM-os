import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  canSendDirectFacultyNotifications,
  validateDirectFacultyNotificationInput,
  type AuthorizedFacultyRecipient,
  type DirectFacultySelectionMode,
  type SendDirectFacultyResult,
  type SentDirectFacultyNotification,
  type SentDirectFacultyRecipientStatus,
} from "@/lib/notifications/direct-faculty";
import { isUuid } from "@/lib/ids/uuid";
import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export { canSendDirectFacultyNotifications };

async function requireDirectFacultySender() {
  const session = await requireActiveUser();
  if (!canSendDirectFacultyNotifications(session.roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Academics Admin or Faculty Coordinator can send direct faculty notifications.",
    );
  }
  return session;
}

function mapDirectFacultyRpcError(error: { code?: string; message?: string }): AppError {
  const msg = error.message ?? "";
  if (msg.includes("NOTIFICATION_FORBIDDEN") || error.code === "42501") {
    return new AppError(
      "FORBIDDEN",
      "You are not authorized to notify one or more of the selected faculty members.",
    );
  }
  if (msg.includes("NOTIFICATION_VALIDATION")) {
    return new AppError("VALIDATION_ERROR", "Notification details are invalid.");
  }
  if (msg.includes("NOTIFICATION_NO_RECIPIENTS")) {
    return new AppError(
      "CONFLICT",
      "No active, authorized faculty members matched your selection.",
    );
  }
  if (msg.includes("function") || error.code === "PGRST202") {
    return new AppError(
      "INTERNAL_ERROR",
      "Direct faculty notifications are not available yet.",
    );
  }
  return new AppError("INTERNAL_ERROR", "Notification request could not be completed.");
}

export async function listAuthorizedDirectFacultyRecipients(
  campusId?: string | null,
): Promise<AuthorizedFacultyRecipient[]> {
  if (!isPublicSupabaseConfigured()) {
    return [];
  }
  await requireDirectFacultySender();
  if (campusId != null && campusId !== "" && !isUuid(campusId)) {
    throw new AppError("VALIDATION_ERROR", "Invalid campus filter.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_authorized_direct_faculty_recipients", {
    p_campus_id: campusId && isUuid(campusId) ? campusId : null,
  });
  if (error) {
    logger.warn("Direct faculty recipient directory failed", { code: error.code });
    throw mapDirectFacultyRpcError(error);
  }

  return ((data ?? []) as Array<{
    faculty_profile_id: string;
    user_id: string;
    employee_id: string;
    full_name: string;
    department: string | null;
    designation: string | null;
    faculty_role: string;
    campus_ids: string[] | null;
    campus_names: string[] | null;
  }>).map((row) => ({
    facultyProfileId: row.faculty_profile_id,
    userId: row.user_id,
    employeeId: row.employee_id,
    fullName: row.full_name,
    department: row.department,
    designation: row.designation,
    facultyRole: row.faculty_role || "Faculty",
    campusIds: Array.isArray(row.campus_ids) ? row.campus_ids : [],
    campusNames: Array.isArray(row.campus_names) ? row.campus_names : [],
  }));
}

export async function sendDirectFacultyNotification(rawInput: {
  selectionMode?: unknown;
  facultyProfileIds?: unknown;
  title?: unknown;
  message?: unknown;
  ctaPath?: unknown;
  idempotencyKey?: unknown;
  campusId?: unknown;
}): Promise<SendDirectFacultyResult> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  if (!isNotificationsEnabled()) {
    throw new AppError("CONFLICT", "Notifications are currently disabled.");
  }
  await requireDirectFacultySender();

  const validated = validateDirectFacultyNotificationInput(rawInput);
  if (!validated.ok) {
    throw new AppError("VALIDATION_ERROR", validated.error);
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("send_direct_faculty_notification", {
    p_selection_mode: validated.data.selectionMode,
    p_faculty_profile_ids:
      validated.data.selectionMode === "SELECTED" ? validated.data.facultyProfileIds : null,
    p_title: validated.data.title,
    p_body_text: validated.data.message,
    p_cta_path: validated.data.ctaPath,
    p_idempotency_key: validated.data.idempotencyKey,
    p_campus_id: validated.data.campusId,
  });

  if (error) {
    logger.warn("Direct faculty notification send failed", { code: error.code });
    throw mapDirectFacultyRpcError(error);
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | { event_id?: string; recipient_count?: number; deduplicated?: boolean }
    | null
    | undefined;
  if (!row?.event_id) {
    throw new AppError("INTERNAL_ERROR", "Notification delivery status could not be confirmed.");
  }

  return {
    eventId: String(row.event_id),
    recipientCount: Number(row.recipient_count ?? 0),
    deduplicated: Boolean(row.deduplicated),
  };
}

export async function listSentDirectFacultyNotifications(
  limit = 25,
): Promise<SentDirectFacultyNotification[]> {
  if (!isPublicSupabaseConfigured()) {
    return [];
  }
  await requireDirectFacultySender();
  const clamped = Math.max(1, Math.min(Math.trunc(limit) || 25, 100));
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_sent_direct_faculty_notifications", {
    p_limit: clamped,
  });
  if (error) {
    logger.warn("Direct faculty sent history failed", { code: error.code });
    throw mapDirectFacultyRpcError(error);
  }

  return ((data ?? []) as Array<{
    event_id: string;
    title: string;
    body_text: string;
    cta_path: string | null;
    created_at: string;
    sender_user_id: string | null;
    sender_name: string | null;
    selection_mode: string | null;
    recipient_count: number;
    delivered_count: number;
    read_count: number;
    unread_count: number;
    recipients: unknown;
  }>).map((row) => ({
    eventId: row.event_id,
    title: row.title,
    bodyText: row.body_text,
    ctaPath: row.cta_path,
    createdAt: row.created_at,
    senderUserId: row.sender_user_id,
    senderName: row.sender_name || "Staff",
    selectionMode: (row.selection_mode === "ALL" ? "ALL" : "SELECTED") as DirectFacultySelectionMode,
    recipientCount: Number(row.recipient_count ?? 0),
    deliveredCount: Number(row.delivered_count ?? 0),
    readCount: Number(row.read_count ?? 0),
    unreadCount: Number(row.unread_count ?? 0),
    recipients: Array.isArray(row.recipients)
      ? (row.recipients as SentDirectFacultyRecipientStatus[])
      : [],
  }));
}
