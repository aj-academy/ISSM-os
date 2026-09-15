import type { NotificationEventKey } from "@/types/notifications";
import type { TimetableChangeEvent, TimetableStatus } from "@/types/timetable";

export function timetableNotificationEventKey(input: {
  action: "PUBLISH" | "UPDATE" | "ARCHIVE" | "CANCEL" | "RESCHEDULE";
  previousStatus: TimetableStatus;
}): NotificationEventKey | null {
  if (input.action === "PUBLISH") {
    return input.previousStatus === "DRAFT" ? "TIMETABLE_CREATED" : null;
  }
  if (input.action === "CANCEL") return "TIMETABLE_CANCELLED";
  if (input.action === "RESCHEDULE") return "TIMETABLE_RESCHEDULED";
  if (input.action === "UPDATE" && input.previousStatus === "PUBLISHED") {
    return "TIMETABLE_UPDATED";
  }
  if (input.action === "ARCHIVE" && input.previousStatus === "PUBLISHED") {
    return "TIMETABLE_UPDATED";
  }
  return null;
}

export function shouldNotifyTimetableStudents(event: TimetableChangeEvent | NotificationEventKey) {
  return (
    event === "TIMETABLE_CREATED" ||
    event === "TIMETABLE_UPDATED" ||
    event === "TIMETABLE_CANCELLED" ||
    event === "TIMETABLE_RESCHEDULED"
  );
}

export function uniqueAssignmentIds(ids: Array<string | null | undefined>) {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}
