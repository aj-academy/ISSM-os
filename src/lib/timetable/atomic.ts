export const ATOMIC_TIMETABLE_RPCS = [
  "publish_timetable_with_notifications",
  "update_published_timetable_with_notifications",
  "archive_published_timetable_with_notifications",
  "cancel_timetable_occurrence_with_notifications",
  "reschedule_timetable_occurrence_with_notifications",
] as const;

export function timetableOperationKey(action: string, entityId: string, version: number | string) {
  return `${action}:${entityId}:${version}`;
}

export function mapAtomicTimetableError(message: string): "CONFLICT" | "FORBIDDEN" | "VALIDATION_ERROR" | "INTERNAL_ERROR" {
  if (
    message.includes("TIMETABLE_CONFLICT") ||
    message.includes("TIMETABLE_SLOT_CONFLICT") ||
    message.includes("TIMETABLE_PUBLISHED_PROTECTED")
  ) {
    return "CONFLICT";
  }
  if (message.includes("TIMETABLE_FORBIDDEN") || message.includes("NOTIFICATION_FORBIDDEN")) {
    return "FORBIDDEN";
  }
  if (message.includes("TIMETABLE_VALIDATION")) {
    return "VALIDATION_ERROR";
  }
  return "INTERNAL_ERROR";
}

export function atomicFailureRollsBack(kind: "notification" | "audit" | "email_queue") {
  return kind === "notification" || kind === "audit" || kind === "email_queue";
}

export function resendFailureRollsBackBusiness() {
  return false;
}

export type AtomicTimetableResult = {
  eventId: string;
  replayed: boolean;
  recipientCount: number;
  entry: Record<string, unknown>;
  exception: Record<string, unknown> | null;
};
