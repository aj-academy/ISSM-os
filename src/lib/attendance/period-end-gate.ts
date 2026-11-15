/**
 * Period-wise "Class Finished" may open only after the scheduled end
 * in the institution timezone (past civil dates are always allowed).
 */

export function normalizeClock(value: string): string {
  const trimmed = value.trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed.slice(0, 5);
  if (/^\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  return trimmed;
}

/** True when attendanceDate is strictly before civilToday (YYYY-MM-DD). */
export function isPastCivilDate(attendanceDate: string, civilToday: string): boolean {
  return attendanceDate < civilToday;
}

/**
 * Returns true when the period may be finished / attendance opened.
 * - Past civil dates: always true
 * - Today: now HH:mm >= endTime HH:mm
 * - Future civil dates: false (caller should also block via future-date guard)
 */
export function isPeriodFinishedForAttendance(input: {
  attendanceDate: string;
  endTime: string;
  civilToday: string;
  nowClockHm: string;
}): boolean {
  if (isPastCivilDate(input.attendanceDate, input.civilToday)) return true;
  if (input.attendanceDate > input.civilToday) return false;
  const end = normalizeClock(input.endTime);
  const now = normalizeClock(input.nowClockHm);
  return now >= end;
}

export function periodFinishBlockedReason(input: {
  attendanceDate: string;
  endTime: string;
  civilToday: string;
  nowClockHm: string;
}): string | null {
  if (isPeriodFinishedForAttendance(input)) return null;
  if (input.attendanceDate > input.civilToday) {
    return "Future classes cannot be finished yet.";
  }
  return `Class Finished is available after ${normalizeClock(input.endTime)}.`;
}
