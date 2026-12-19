import "server-only";

import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { NotificationEventKey } from "@/types/notifications";

export type AcademicsNotifyResult = {
  emitted: boolean;
  reason?: string;
  eventId?: string;
};

const SECURED_ACADEMICS_EVENTS = new Set<NotificationEventKey>([
  "SUBJECT_FACULTY_ASSIGNED",
  "CLASS_TEACHER_ASSIGNED",
  "MENTOR_ASSIGNED",
  "ATTENDANCE_CORRECTION_REQUESTED",
  "ATTENDANCE_CORRECTION_DECIDED",
  "MARKS_SUBMITTED",
  "MARKS_LOCKED",
  "MARKS_CORRECTION_REQUESTED",
  "MARKS_CORRECTION_DECIDED",
  "DOCUMENT_REQUESTED",
  "DOCUMENT_SUBMITTED",
  "DOCUMENT_VERIFIED",
  "DOCUMENT_REJECTED",
  "STUDENT_ENROLLED",
]);

/**
 * Best-effort Academics secured fan-out.
 * RPC derives recipients/title/CTA server-side (migration 20261215220000).
 * Callers pass only event key + source entity id — never user IDs or links.
 */
export async function maybeNotifyAcademicUsers(input: {
  eventKey: NotificationEventKey;
  sourceEntityId: string;
  metadata?: Record<string, unknown>;
}): Promise<AcademicsNotifyResult> {
  if (!isNotificationsEnabled()) {
    return { emitted: false, reason: "NOTIFICATIONS_DISABLED" };
  }
  if (!SECURED_ACADEMICS_EVENTS.has(input.eventKey)) {
    return { emitted: false, reason: "EVENT_NOT_ALLOWED" };
  }
  if (!input.sourceEntityId) {
    return { emitted: false, reason: "SOURCE_REQUIRED" };
  }

  try {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase.rpc("record_academic_user_notification_fanout", {
      p_event_key: input.eventKey,
      p_source_entity_id: input.sourceEntityId,
      p_metadata: input.metadata ?? {},
    });
    if (error) {
      logger.warn("Academics notification fan-out failed", {
        code: error.code,
        eventKey: input.eventKey,
      });
      const msg = error.message ?? "";
      return {
        emitted: false,
        reason: msg.includes("function") || msg.includes("PGRST202") ? "RPC_MISSING" : "FANOUT_FAILED",
      };
    }
    return { emitted: true, eventId: String(data) };
  } catch (error) {
    logger.warn("Academics notification fan-out threw", {
      message: error instanceof Error ? error.message : "unknown",
      eventKey: input.eventKey,
    });
    return { emitted: false, reason: "FANOUT_FAILED" };
  }
}
