/**
 * A conducted row is visible only when it belongs to the signed-in student.
 * A class that was not conducted stays visible without copying another student's mark.
 */
export function keepStudentAttendanceHistoryRow(
  conductStatus: string,
  entryBelongsToViewer: boolean,
): boolean {
  if (conductStatus !== "CONDUCTED") return true;
  return entryBelongsToViewer;
}

/** Non-conducted sessions never surface a present/absent mark. */
export function studentHistoryStatus(
  conductStatus: string,
  ownStatus: string | null,
): string | null {
  if (conductStatus !== "CONDUCTED") return null;
  return ownStatus;
}

const DAILY_SLOT_RANK: Record<string, number> = { MORNING: 0, AFTERNOON: 1 };

export function compareStudentAttendanceHistoryRows(
  a: {
    attendanceDate: string;
    dailySlot: string | null;
    subjectName: string;
    periodLabel: string;
  },
  b: {
    attendanceDate: string;
    dailySlot: string | null;
    subjectName: string;
    periodLabel: string;
  },
): number {
  const byDate = b.attendanceDate.localeCompare(a.attendanceDate);
  if (byDate !== 0) return byDate;
  const slotA = a.dailySlot ? (DAILY_SLOT_RANK[a.dailySlot] ?? 2) : 2;
  const slotB = b.dailySlot ? (DAILY_SLOT_RANK[b.dailySlot] ?? 2) : 2;
  if (slotA !== slotB) return slotA - slotB;
  const bySubject = a.subjectName.localeCompare(b.subjectName);
  if (bySubject !== 0) return bySubject;
  return a.periodLabel.localeCompare(b.periodLabel);
}

export function foldStudentDailyPresence(
  rows: Array<{
    attendanceDate: string;
    mode: string;
    dailySlot: string | null;
    conductStatus: string;
    status: string | null;
  }>,
  limitDays = 14,
): Array<{ attendanceDate: string; morning: string | null; afternoon: string | null }> {
  const byDate = new Map<string, { morning: string | null; afternoon: string | null }>();
  for (const row of rows) {
    if (row.mode !== "TWICE_DAILY" || row.conductStatus !== "CONDUCTED") continue;
    const attendanceDate = row.attendanceDate.slice(0, 10);
    const current = byDate.get(attendanceDate) ?? { morning: null, afternoon: null };
    if (row.dailySlot === "MORNING") current.morning = row.status;
    if (row.dailySlot === "AFTERNOON") current.afternoon = row.status;
    byDate.set(attendanceDate, current);
  }
  return [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, limitDays)
    .map(([attendanceDate, slots]) => ({
      attendanceDate,
      morning: slots.morning,
      afternoon: slots.afternoon,
    }));
}
