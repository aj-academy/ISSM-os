export type ClassTeacherAttendanceMode = "TWICE_DAILY" | "PERIOD_WISE";

export function classTeacherCanAuthorizeMode(mode: ClassTeacherAttendanceMode) {
  return mode === "TWICE_DAILY";
}

export function classTeacherCanAccessHistoricalSession(input: {
  mode: ClassTeacherAttendanceMode;
  assignmentSectionId: string;
  sessionSectionId: string;
  status: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  attendanceDate: string;
  timeZone: string;
}) {
  if (!classTeacherCanAuthorizeMode(input.mode)) return false;
  if (input.assignmentSectionId !== input.sessionSectionId) return false;
  return classTeacherAssignmentAuthorizesDate(input);
}

export function civilDateInTimeZone(instant: Date, timeZone: string): string | null {
  const trimmed = timeZone.trim();
  if (!trimmed || Number.isNaN(instant.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: trimmed,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(instant);
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (!year || !month || !day) return null;
    return `${year}-${month}-${day}`;
  } catch {
    return null;
  }
}

/**
 * A class-teacher row authorizes a TWICE_DAILY date only while it is ACTIVE
 * and the civil date falls inside its effective window. CLOSED rows do not
 * regain rights for historical dates.
 */
export function classTeacherAssignmentAuthorizesDate(input: {
  status: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  attendanceDate: string;
  timeZone: string;
}) {
  if (input.status !== "ACTIVE") return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.attendanceDate)) return false;
  const fromDate = civilDateInTimeZone(new Date(input.effectiveFrom), input.timeZone);
  if (!fromDate || input.attendanceDate < fromDate) return false;
  if (input.effectiveTo) {
    const toDate = civilDateInTimeZone(new Date(input.effectiveTo), input.timeZone);
    if (!toDate || input.attendanceDate > toDate) return false;
  }
  return true;
}
