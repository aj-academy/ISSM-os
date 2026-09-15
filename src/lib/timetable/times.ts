export function normalizeTime(value: string): string {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) {
    return value;
  }
  return `${match[1]}:${match[2]}`;
}

export function timeToMinutes(value: string): number {
  const normalized = normalizeTime(value);
  const [hours, minutes] = normalized.split(":").map(Number);
  return hours * 60 + minutes;
}

export function timesOverlap(startA: string, endA: string, startB: string, endB: string) {
  return timeToMinutes(startA) < timeToMinutes(endB) && timeToMinutes(endA) > timeToMinutes(startB);
}

export function isValidTimeRange(start: string, end: string) {
  return /^(\d{2}):(\d{2})(?::(\d{2}))?$/.test(start) && timeToMinutes(end) > timeToMinutes(start);
}

export function civilDatesOverlap(
  fromA: string,
  toA: string | null | undefined,
  fromB: string,
  toB: string | null | undefined,
) {
  const endA = toA ?? "9999-12-31";
  const endB = toB ?? "9999-12-31";
  return fromA <= endB && fromB <= endA;
}
