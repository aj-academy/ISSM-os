/** Canonical teaching period length for new timetable UI defaults. */
export const PERIOD_MINUTES = 45;

/** Safe display window when institution config is absent (08:00–18:00). */
export const DEFAULT_DAY_START_MINUTES = 8 * 60;
export const DEFAULT_DAY_END_MINUTES = 18 * 60;

export const PX_PER_PERIOD = 54;

export function timeToMinutes(value: string): number {
  const [h, m] = value.slice(0, 5).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToTime(total: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, total));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function addMinutesToTime(value: string, minutes: number): string {
  return minutesToTime(timeToMinutes(value) + minutes);
}

/** Snap a Y-offset (px) within the grid to a period start time. */
export function slotStartFromOffset(
  y: number,
  dayStartMinutes = DEFAULT_DAY_START_MINUTES,
  dayEndMinutes = DEFAULT_DAY_END_MINUTES,
  pxPerPeriod = PX_PER_PERIOD,
): string {
  const maxIndex = Math.max(0, Math.floor((dayEndMinutes - dayStartMinutes) / PERIOD_MINUTES) - 1);
  const index = Math.min(maxIndex, Math.max(0, Math.floor(y / pxPerPeriod)));
  return minutesToTime(dayStartMinutes + index * PERIOD_MINUTES);
}

export function periodLabels(
  dayStartMinutes = DEFAULT_DAY_START_MINUTES,
  dayEndMinutes = DEFAULT_DAY_END_MINUTES,
): string[] {
  const labels: string[] = [];
  for (let t = dayStartMinutes; t < dayEndMinutes; t += PERIOD_MINUTES) {
    labels.push(minutesToTime(t));
  }
  return labels;
}

export function intervalsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  const a0 = timeToMinutes(startA);
  const a1 = timeToMinutes(endA);
  const b0 = timeToMinutes(startB);
  const b1 = timeToMinutes(endB);
  return a0 < b1 && b0 < a1;
}

export function displayRangeForOccurrences(
  occurrences: Array<{ startTime: string; endTime: string }>,
  fallbackStart = DEFAULT_DAY_START_MINUTES,
  fallbackEnd = DEFAULT_DAY_END_MINUTES,
): { startMinutes: number; endMinutes: number } {
  let start = fallbackStart;
  let end = fallbackEnd;
  for (const row of occurrences) {
    start = Math.min(start, timeToMinutes(row.startTime));
    end = Math.max(end, timeToMinutes(row.endTime));
  }
  // Align outward to period boundaries so labels stay clean.
  start = Math.floor(start / PERIOD_MINUTES) * PERIOD_MINUTES;
  end = Math.ceil(end / PERIOD_MINUTES) * PERIOD_MINUTES;
  if (end <= start) end = start + PERIOD_MINUTES;
  return { startMinutes: start, endMinutes: end };
}
