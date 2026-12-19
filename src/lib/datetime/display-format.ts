/**
 * Authoritative human-readable dates for ISSM-OS.
 *
 * Display format is DD/MM/YY, for example 30/11/26.
 * Date-and-time display is DD/MM/YY, HH:mm.
 *
 * This module is display-only. Do not use its output as a database value,
 * API field, date-input value, import/export key, or sort key.
 * ISO timestamps and YYYY-MM-DD civil dates stay unchanged everywhere else.
 */

export const ISSM_DISPLAY_TIME_ZONE = "Asia/Kolkata";
export const ISSM_DISPLAY_DATE_PATTERN = /^\d{2}\/\d{2}\/\d{2}$/;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const NAIVE_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/;
const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;

export type DisplayDateInput = string | number | Date | null | undefined;

export type DisplayFormatOptions = {
  /** IANA zone for absolute instants. Date-only and naive civil values are not shifted. */
  timeZone?: string | null;
  /** Zone used when `timeZone` is missing or invalid. Defaults to Asia/Kolkata. */
  fallbackTimeZone?: string | null;
  /** Returned for null, blank, and invalid values. Defaults to an em dash. */
  fallback?: string;
};

type CivilParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

function isValidIanaTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat("en-GB", { timeZone }).format(0);
    return true;
  } catch {
    return false;
  }
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function twoDigitYear(year: number): string {
  return pad(Math.abs(year) % 100);
}

function fallbackOf(options?: DisplayFormatOptions): string {
  return options?.fallback ?? "—";
}

function resolveTimeZone(options?: DisplayFormatOptions): string {
  const fallback = options?.fallbackTimeZone?.trim() || ISSM_DISPLAY_TIME_ZONE;
  const safeFallback = isValidIanaTimeZone(fallback) ? fallback : "UTC";
  const requested = options?.timeZone?.trim() ?? "";
  if (!requested) return safeFallback;
  return isValidIanaTimeZone(requested) ? requested : safeFallback;
}

function validCivilDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function validClock(hour: number, minute: number): boolean {
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

function dateOnlyParts(value: string): CivilParts | null {
  const match = DATE_ONLY.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!validCivilDate(year, month, day)) return null;
  return { year, month, day, hour: 0, minute: 0 };
}

function naiveParts(value: string): CivilParts | null {
  const trimmed = value.trim();
  if (HAS_OFFSET.test(trimmed) || !NAIVE_DATE_TIME.test(trimmed)) return null;
  const match = NAIVE_DATE_TIME.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (!validCivilDate(year, month, day) || !validClock(hour, minute)) return null;
  return { year, month, day, hour, minute };
}

function formatParts(parts: Pick<CivilParts, "year" | "month" | "day">): string {
  return `${pad(parts.day)}/${pad(parts.month)}/${twoDigitYear(parts.year)}`;
}

function formatClock(parts: Pick<CivilParts, "hour" | "minute">): string {
  return `${pad(parts.hour)}:${pad(parts.minute)}`;
}

function zonedParts(date: Date, timeZone: string): CivilParts | null {
  if (Number.isNaN(date.getTime())) return null;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const map: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hourRaw = map.hour === "24" ? "00" : (map.hour ?? "");
  const hour = Number(hourRaw);
  const minute = Number(map.minute);
  if (!validCivilDate(year, month, day) || !validClock(hour, minute)) return null;
  return { year, month, day, hour, minute };
}

function instantParts(value: DisplayDateInput, options?: DisplayFormatOptions): CivilParts | null {
  if (value == null || value === "") return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (DATE_ONLY.test(trimmed)) return dateOnlyParts(trimmed);
    if (!HAS_OFFSET.test(trimmed) && NAIVE_DATE_TIME.test(trimmed)) return naiveParts(trimmed);
    const civilPrefix = /^(\d{4})-(\d{2})-(\d{2})(?:\D|$)/.exec(trimmed);
    if (civilPrefix && !validCivilDate(Number(civilPrefix[1]), Number(civilPrefix[2]), Number(civilPrefix[3]))) {
      return null;
    }
  }
  const date =
    value instanceof Date
      ? value
      : new Date(value as string | number);
  return zonedParts(date, resolveTimeZone(options));
}

function hasExplicitTime(value: DisplayDateInput): boolean {
  if (value instanceof Date || typeof value === "number") return true;
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || dateOnlyParts(trimmed)) return false;
  return true;
}

/** Human date. Date-only strings stay on that civil day in every timezone. */
export function formatDisplayDate(
  value: DisplayDateInput,
  options?: DisplayFormatOptions,
): string {
  const parts = instantParts(value, options);
  return parts ? formatParts(parts) : fallbackOf(options);
}

/** Clock in HH:mm. Date-only values have no clock and use the fallback. */
export function formatDisplayTime(
  value: DisplayDateInput,
  options?: DisplayFormatOptions,
): string {
  if (!hasExplicitTime(value)) return fallbackOf(options);
  const parts = instantParts(value, options);
  return parts ? formatClock(parts) : fallbackOf(options);
}

/**
 * Human date and time. The time is omitted for date-only values so a civil
 * day is not presented as midnight.
 */
export function formatDisplayDateTime(
  value: DisplayDateInput,
  options?: DisplayFormatOptions,
): string {
  const parts = instantParts(value, options);
  if (!parts) return fallbackOf(options);
  const date = formatParts(parts);
  if (!hasExplicitTime(value)) return date;
  return `${date}, ${formatClock(parts)}`;
}

/**
 * Preserve a value that belongs in `<input type="date">`.
 * Returns YYYY-MM-DD, never DD/MM/YY.
 */
export function toDateInputValue(value: string | null | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  const exact = DATE_ONLY.exec(trimmed);
  if (exact) {
    const year = Number(exact[1]);
    const month = Number(exact[2]);
    const day = Number(exact[3]);
    return validCivilDate(year, month, day) ? trimmed : "";
  }
  const prefix = /^(\d{4}-\d{2}-\d{2})(?:[T\s]|$)/.exec(trimmed);
  if (!prefix) return "";
  const [year, month, day] = prefix[1].split("-").map(Number);
  return validCivilDate(year, month, day) ? prefix[1] : "";
}
