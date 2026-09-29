import type { NotificationEventKey } from "@/types/notifications";
import type { TimetableChangeEvent, TimetableStatus } from "@/types/timetable";
import type { AssessmentNotificationIntent } from "@/lib/academic/assessment-notifications";
import type { AcademicAssessmentAction } from "@/types/academic-assessments";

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

/** Maps Assessment lifecycle actions onto reserved ASSESSMENT_* notification keys. */
export function assessmentNotificationEventKeyForAction(
  action: Extract<AcademicAssessmentAction, "SCHEDULE" | "RESCHEDULE" | "CANCEL" | "COMPLETE">,
): Extract<NotificationEventKey, "ASSESSMENT_CREATED" | "ASSESSMENT_UPDATED"> | null {
  if (action === "SCHEDULE") return "ASSESSMENT_CREATED";
  if (action === "RESCHEDULE" || action === "CANCEL") return "ASSESSMENT_UPDATED";
  // COMPLETED notifications are optional and currently off.
  return null;
}

export function shouldNotifyAssessmentStudents(intent: AssessmentNotificationIntent | NotificationEventKey) {
  return (
    intent === "SCHEDULED" ||
    intent === "RESCHEDULED" ||
    intent === "CANCELLED" ||
    intent === "ASSESSMENT_CREATED" ||
    intent === "ASSESSMENT_UPDATED"
  );
}

export function uniqueAssignmentIds(ids: Array<string | null | undefined>) {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}
