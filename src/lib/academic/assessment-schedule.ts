import { isCivilDate } from "@/lib/academic/faculty-access";
import { AppError } from "@/lib/errors/app-error";
import {
  civilDateTimeToUtcIso,
  isValidIanaTimeZone,
  utcIsoToCivilDateTime,
} from "@/lib/placement/institution-datetime";

const CIVIL_DATE_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

export const ACADEMIC_ASSESSMENT_TIMEZONE_MESSAGE =
  "Institution timezone must be configured before scheduling assessments.";

/** Institution-local wall-clock value from a datetime-local input, e.g. 2026-10-05T09:30. */
export function isAssessmentCivilDateTime(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const match = CIVIL_DATE_TIME.exec(value);
  if (!match || !isCivilDate(match[1])) {
    return false;
  }
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = Number(match[4] ?? 0);
  return hour <= 23 && minute <= 59 && second <= 59;
}

export function normalizeAssessmentCivilDateTime(value: string) {
  const match = CIVIL_DATE_TIME.exec(value);
  if (!match || !isAssessmentCivilDateTime(value)) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid date and time.");
  }
  return `${match[1]}T${match[2]}:${match[3]}:${match[4] ?? "00"}`;
}

/** The civil date faculty assignment effectiveness is checked against. */
export function assessmentCivilDateFromCivilDateTime(value: string) {
  return normalizeAssessmentCivilDateTime(value).slice(0, 10);
}

export function isAssessmentEndBeforeStart(startsAt: string, endsAt: string | null) {
  if (endsAt === null) {
    return false;
  }
  return normalizeAssessmentCivilDateTime(endsAt) < normalizeAssessmentCivilDateTime(startsAt);
}

export function assertAssessmentTimeZone(timeZone: string | null | undefined) {
  const trimmed = timeZone?.trim() ?? "";
  if (!trimmed || !isValidIanaTimeZone(trimmed)) {
    throw new AppError("VALIDATION_ERROR", ACADEMIC_ASSESSMENT_TIMEZONE_MESSAGE);
  }
  return trimmed;
}

export function toAssessmentInstants(
  schedule: { startsAt: string; endsAt: string | null },
  timeZone: string | null | undefined,
) {
  const zone = assertAssessmentTimeZone(timeZone);
  if (isAssessmentEndBeforeStart(schedule.startsAt, schedule.endsAt)) {
    throw new AppError("VALIDATION_ERROR", "End time cannot be before the start time.");
  }
  return {
    startsAt: civilDateTimeToUtcIso(normalizeAssessmentCivilDateTime(schedule.startsAt), zone),
    endsAt:
      schedule.endsAt === null
        ? null
        : civilDateTimeToUtcIso(normalizeAssessmentCivilDateTime(schedule.endsAt), zone),
  };
}

/** Civil date (institution-local) of a stored starts_at instant. */
export function assessmentCivilDateFromInstant(
  startsAtIso: string,
  timeZone: string | null | undefined,
) {
  const zone = assertAssessmentTimeZone(timeZone);
  const civil = utcIsoToCivilDateTime(startsAtIso, zone);
  const date = civil.slice(0, 10);
  if (!isCivilDate(date)) {
    throw new AppError("VALIDATION_ERROR", "Assessment start time is invalid.");
  }
  return date;
}
