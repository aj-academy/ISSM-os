import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { templateKeyForEvent } from "@/lib/notifications/templates";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { NotificationEventKey, NotificationImportance } from "@/types/notifications";

export async function recordNotificationEvent(input: {
  eventKey: NotificationEventKey;
  sourceEntityType: string;
  sourceEntityId: string;
  assignmentIds: string[];
  title: string;
  bodyText: string;
  ctaStudent: string;
  ctaFaculty: string;
  importance?: NotificationImportance;
  templateKey?: string;
  metadata?: Record<string, unknown>;
}) {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  // Authz is enforced by record_notification_event_fanout
  // (notification_caller_can_manage_assignments). Do not require timetable
  // managers only — faculty assessment/marks publishers must be able to emit.
  await requireActiveUser();
  if (input.assignmentIds.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Notification recipients could not be resolved.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("record_notification_event_fanout", {
    p_event_key: input.eventKey,
    p_source_entity_type: input.sourceEntityType,
    p_source_entity_id: input.sourceEntityId,
    p_assignment_ids: input.assignmentIds,
    p_title: input.title,
    p_body_text: input.bodyText,
    p_cta_student: input.ctaStudent,
    p_cta_faculty: input.ctaFaculty,
    p_importance: input.importance ?? "NORMAL",
    p_template_key: input.templateKey ?? templateKeyForEvent(input.eventKey),
    p_metadata: input.metadata ?? {},
  });
  if (error) {
    if (error.message.includes("NOTIFICATION_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "You cannot notify recipients outside your academic scope.");
    }
    throw new AppError("INTERNAL_ERROR", "Notifications could not be recorded.");
  }
  return String(data);
}
