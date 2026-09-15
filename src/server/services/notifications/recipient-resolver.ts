import "server-only";

import { dedupeRecipients, resolveNotificationRecipients as resolveFromAssignments } from "@/lib/notifications/recipients";
import type { NotificationEventKey, NotificationRecipient } from "@/types/notifications";

export type RecipientResolverInput = {
  eventKey: NotificationEventKey;
  sourceEntityType: string;
  sourceEntityId: string;
  assignmentIds: string[];
};

/**
 * Modules must not assemble recipient emails themselves.
 * Timetable production resolution runs inside record_notification_event_fanout
 * so the browser never supplies user IDs.
 */
export function resolveNotificationRecipients(input: {
  eventKey: NotificationEventKey;
  sourceEntityType: string;
  sourceEntityId: string;
  targetContext: {
    assignmentRecipients: NotificationRecipient[][];
    previousAssignmentRecipients?: NotificationRecipient[][];
  };
}) {
  return resolveFromAssignments({
    assignmentRecipients: input.targetContext.assignmentRecipients,
    previousAssignmentRecipients: input.targetContext.previousAssignmentRecipients,
  });
}

export function assertNoClientRecipientOverride(payload: Record<string, unknown>) {
  if ("recipientUserIds" in payload || "toEmails" in payload || "recipients" in payload) {
    throw new Error("CLIENT_RECIPIENTS_REJECTED");
  }
}

export { dedupeRecipients };
