import type { IsoWeekday } from "@/types/timetable";

export const DEFAULT_INSTITUTION_TIMEZONE = "Asia/Kolkata";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** ISO 8601: 1 = Monday … 7 = Sunday. Never mix with JS Date.getDay() (0 = Sunday). */
export function isIsoWeekday(value: number): value is IsoWeekday {
  return Number.isInteger(value) && value >= 1 && value <= 7;
}

export function isCivilDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export function isoWeekdayFromCivilDate(date: string): IsoWeekday {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    throw new Error("Civil date must be YYYY-MM-DD.");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return (utcDay === 0 ? 7 : utcDay) as IsoWeekday;
}

export function civilTodayInTimeZone(timeZone: string): string | null {
  const trimmed = timeZone.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: trimmed,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (!year || !month || !day) {
      return null;
    }
    return `${year}-${month}-${day}`;
  } catch {
    return null;
  }
}

export function todayCivilDate(timeZone?: string | null): string {
  const preferred = timeZone?.trim();
  if (preferred) {
    const resolved = civilTodayInTimeZone(preferred);
    if (resolved) return resolved;
  }
  return (
    civilTodayInTimeZone(DEFAULT_INSTITUTION_TIMEZONE) ??
    new Date().toISOString().slice(0, 10)
  );
}

export function defaultCivilWeekStart(timeZone?: string | null): string {
  return mondayOfCivilWeek(todayCivilDate(timeZone));
}

/** Wall-clock HH:mm in the institution timezone. */
export function clockHmInTimeZone(timeZone: string, at: Date = new Date()): string | null {
  const trimmed = timeZone.trim();
  if (!trimmed) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: trimmed,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(at);
    const hour = parts.find((part) => part.type === "hour")?.value;
    const minute = parts.find((part) => part.type === "minute")?.value;
    if (!hour || !minute) return null;
    return `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
  } catch {
    return null;
  }
}

export function mondayOfCivilWeek(date: string): string {
  const weekday = isoWeekdayFromCivilDate(date);
  return addCivilDays(date, 1 - weekday);
}

export function addCivilDays(date: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    throw new Error("Civil date must be YYYY-MM-DD.");
  }
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return utc.toISOString().slice(0, 10);
}

export function weekDates(weekStartMonday: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addCivilDays(weekStartMonday, index));
}

export function monthStartCivilDate(year: number, monthIndex: number): string {
  const utc = new Date(Date.UTC(year, monthIndex, 1));
  return utc.toISOString().slice(0, 10);
}

export function shiftCivilMonth(anchorCivilDate: string, deltaMonths: number): string {
  const safe = isCivilDate(anchorCivilDate) ? anchorCivilDate : todayCivilDate();
  const [year, month] = safe.split("-").map(Number);
  return monthStartCivilDate(year, month - 1 + deltaMonths);
}

export function buildCivilMonthMatrix(anchorCivilDate: string): {
  year: number;
  monthIndex: number;
  label: string;
  weeks: Array<Array<{ date: string; inMonth: boolean }>>;
} {
  const safe = isCivilDate(anchorCivilDate) ? anchorCivilDate : todayCivilDate();
  const [year, month] = safe.split("-").map(Number);
  const monthIndex = month - 1;
  const firstOfMonth = monthStartCivilDate(year, monthIndex);
  const startOffset = isoWeekdayFromCivilDate(firstOfMonth) - 1;
  const gridStart = addCivilDays(firstOfMonth, -startOffset);
  const weeks: Array<Array<{ date: string; inMonth: boolean }>> = [];
  for (let w = 0; w < 6; w += 1) {
    const row: Array<{ date: string; inMonth: boolean }> = [];
    for (let d = 0; d < 7; d += 1) {
      const cellDate = addCivilDays(gridStart, w * 7 + d);
      const cellMonth = Number(cellDate.slice(5, 7)) - 1;
      row.push({
        date: cellDate,
        inMonth: cellMonth === monthIndex,
      });
    }
    weeks.push(row);
  }
  return {
    year,
    monthIndex,
    label: `${MONTH_NAMES[monthIndex] ?? ""} ${year}`.trim(),
    weeks,
  };
}
