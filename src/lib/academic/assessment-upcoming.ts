import { isCivilDate } from "@/lib/academic/faculty-access";
import { isValidIanaTimeZone, utcIsoToCivilDateTime } from "@/lib/placement/institution-datetime";
import { addCivilDays } from "@/lib/timetable/day-of-week";
import type { AcademicAssessmentStatus } from "@/types/academic-assessments";

/** Timing fields shared by staff and student Assessment list rows. */
export type AssessmentTimingFields = {
  status: AcademicAssessmentStatus;
  startsAt: string;
  endsAt?: string | null;
};

/**
 * SCHEDULED and not yet finished. Uses end time when present, otherwise start.
 * Does not change stored status — UI labels only.
 */
export function isUpcomingAssessment(item: AssessmentTimingFields, nowIso: string) {
  if (item.status !== "SCHEDULED") return false;
  const finish = Date.parse(item.endsAt ?? item.startsAt);
  return Number.isFinite(finish) && finish >= Date.parse(nowIso);
}

/**
 * SCHEDULED whose finish time has passed. Derived UI state only —
 * never a stored status and never auto-completes the Assessment.
 */
export function isCompletionPendingAssessment(item: AssessmentTimingFields, nowIso: string) {
  if (item.status !== "SCHEDULED") return false;
  const finish = Date.parse(item.endsAt ?? item.startsAt);
  return Number.isFinite(finish) && finish < Date.parse(nowIso);
}

export type AssessmentRelativeDayLabel = "Today" | "Tomorrow" | "Upcoming" | "Past Due";

function validZone(timeZone: string | null): timeZone is string {
  return !!timeZone && isValidIanaTimeZone(timeZone);
}

export function assessmentCivilDate(iso: string, timeZone: string | null) {
  if (!iso || !validZone(timeZone) || Number.isNaN(Date.parse(iso))) return null;
  const civil = utcIsoToCivilDateTime(iso, timeZone).slice(0, 10);
  return isCivilDate(civil) ? civil : null;
}

/**
 * Relative day label in institution time.
 * "Past Due" is for completion-pending SCHEDULED rows; it is not COMPLETED.
 */
export function assessmentRelativeDayLabel(
  item: AssessmentTimingFields,
  nowIso: string,
  timeZone: string | null,
): AssessmentRelativeDayLabel | null {
  if (!validZone(timeZone)) return null;
  if (item.status === "SCHEDULED" && isCompletionPendingAssessment(item, nowIso)) {
    return "Past Due";
  }
  const start = assessmentCivilDate(item.startsAt, timeZone);
  const today = assessmentCivilDate(nowIso, timeZone);
  if (!start || !today) return null;
  if (start === today) return "Today";
  if (start === addCivilDays(today, 1)) return "Tomorrow";
  if (start > today && item.status === "SCHEDULED") return "Upcoming";
  return null;
}

/** "Today" / "Tomorrow" only — used where a later day should stay unlabeled. */
export function assessmentNearDayLabel(startsAt: string, nowIso: string, timeZone: string | null) {
  const label = assessmentRelativeDayLabel(
    { status: "SCHEDULED", startsAt, endsAt: null },
    nowIso,
    timeZone,
  );
  return label === "Today" || label === "Tomorrow" ? label : null;
}
