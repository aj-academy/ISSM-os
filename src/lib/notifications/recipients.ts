import { uniqueUserIds } from "@/lib/timetable/resolve";
import type { NotificationRecipient } from "@/types/notifications";

export function dedupeRecipients(recipients: NotificationRecipient[]): NotificationRecipient[] {
  const seen = new Set<string>();
  const result: NotificationRecipient[] = [];
  for (const row of recipients) {
    if (seen.has(row.userId)) continue;
    seen.add(row.userId);
    result.push(row);
  }
  return result;
}

export function unionAssignmentAudiences(oldRecipients: NotificationRecipient[], newRecipients: NotificationRecipient[]) {
  return dedupeRecipients([...oldRecipients, ...newRecipients]);
}

export function resolveNotificationRecipients(input: {
  assignmentRecipients: NotificationRecipient[][];
  previousAssignmentRecipients?: NotificationRecipient[][];
}) {
  return excludeInactiveRecipients(
    unionAssignmentAudiences(input.previousAssignmentRecipients?.flat() ?? [], input.assignmentRecipients.flat()),
  );
}

export function excludeInactiveRecipients(
  recipients: Array<NotificationRecipient & { userStatus?: string; profileStatus?: string }>,
) {
  return dedupeRecipients(
    recipients.filter(
      (row) =>
        (row.userStatus ?? "ACTIVE") === "ACTIVE" && (row.profileStatus ?? "ACTIVE") === "ACTIVE",
    ),
  );
}

export function recipientUserIds(recipients: NotificationRecipient[]) {
  return uniqueUserIds(recipients.map((row) => row.userId));
}

export function buildIdempotencyKey(eventId: string, userId: string, templateKey: string) {
  return `${eventId}:${userId}:email:${templateKey}`;
}

export function canRetryDelivery(status: string) {
  return status === "FAILED";
}

export function canManualRetry(status: string) {
  return status === "FAILED";
}

export function isTerminalSuccess(status: string) {
  return status === "PROVIDER_ACCEPTED" || status === "DELIVERED";
}
