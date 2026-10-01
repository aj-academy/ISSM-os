import { AppError } from "@/lib/errors/app-error";

const NAIVE_CIVIL =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const HAS_OFFSET = /(Z|[+-]\d{2}:\d{2})$/i;

const TIMEZONE_REQUIRED_MESSAGE =
  "Institution timezone must be configured before scheduling placement drives.";

export function isValidIanaTimeZone(timeZone: string): boolean {
  const trimmed = timeZone.trim();
  if (!trimmed) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function assertInstitutionTimeZone(timeZone: string | null | undefined): string {
  const trimmed = timeZone?.trim() ?? "";
  if (!trimmed) {
    throw new AppError("VALIDATION_ERROR", TIMEZONE_REQUIRED_MESSAGE);
  }
  if (!isValidIanaTimeZone(trimmed)) {
    throw new AppError("VALIDATION_ERROR", TIMEZONE_REQUIRED_MESSAGE);
  }
  return trimmed;
}

export function isNaiveCivilDateTime(value: string): boolean {
  return NAIVE_CIVIL.test(value) && !HAS_OFFSET.test(value);
}

export function isAbsoluteInstant(value: string): boolean {
  return HAS_OFFSET.test(value.trim()) && !Number.isNaN(Date.parse(value));
}

type CivilParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function parseCivilDateTime(value: string): CivilParts {
  const match = NAIVE_CIVIL.exec(value.trim());
  if (!match) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid date and time.");
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6] ?? 0),
  };
}

function readZonedParts(ms: number, timeZone: string): CivilParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const n = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: n("year"),
    month: n("month"),
    day: n("day"),
    hour: n("hour"),
    minute: n("minute"),
    second: n("second"),
  };
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function civilDateTimeToUtcIso(civil: string, timeZone: string): string {
  const zone = assertInstitutionTimeZone(timeZone);
  const fields = parseCivilDateTime(civil);
  let utcMs = Date.UTC(
    fields.year,
    fields.month - 1,
    fields.day,
    fields.hour,
    fields.minute,
    fields.second,
  );
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const got = readZonedParts(utcMs, zone);
    const gotAsUtc = Date.UTC(got.year, got.month - 1, got.day, got.hour, got.minute, got.second);
    const wantAsUtc = Date.UTC(
      fields.year,
      fields.month - 1,
      fields.day,
      fields.hour,
      fields.minute,
      fields.second,
    );
    const delta = gotAsUtc - wantAsUtc;
    if (delta === 0) break;
    utcMs -= delta;
  }
  const check = readZonedParts(utcMs, zone);
  if (
    check.year !== fields.year ||
    check.month !== fields.month ||
    check.day !== fields.day ||
    check.hour !== fields.hour ||
    check.minute !== fields.minute
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "That date and time is not valid in the institution timezone.",
    );
  }
  return new Date(utcMs).toISOString();
}

export function utcIsoToCivilDateTime(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return "";
  const zone = assertInstitutionTimeZone(timeZone);
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const parts = readZonedParts(ms, zone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function formatInstantInTimeZone(iso: string | null | undefined, timeZone: string | null): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "—";
  const zone = timeZone?.trim() ?? "";
  if (!zone || !isValidIanaTimeZone(zone)) {
    return new Date(ms).toISOString();
  }
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: zone,
    dateStyle: "medium",
    timeStyle: "short",
    hourCycle: "h23",
  }).format(new Date(ms));
}

const HEADER_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * Drive header dates must match on the server and in the browser.
 * A missing institution zone uses UTC, never the host local zone.
 */
export function formatDriveHeaderInstant(iso: string | null, timeZone: string | null) {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "—";
  const trimmed = timeZone?.trim() ?? "";
  const zone = trimmed && isValidIanaTimeZone(trimmed) ? trimmed : "UTC";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  const month = HEADER_MONTHS[Number(part("month")) - 1] ?? "";
  const hour24 = Number(part("hour"));
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const minute = part("minute").padStart(2, "0");
  return `${part("day")} ${month} ${part("year")} • ${hour12}:${minute} ${suffix}`;
}

export function toInstitutionInstant(
  value: string | null | undefined,
  timeZone: string | null,
): string | null {
  const next = value?.trim() ?? "";
  if (!next) return null;
  if (isNaiveCivilDateTime(next)) {
    return civilDateTimeToUtcIso(next, assertInstitutionTimeZone(timeZone));
  }
  if (isAbsoluteInstant(next)) {
    return new Date(next).toISOString();
  }
  throw new AppError("VALIDATION_ERROR", "Enter a valid date and time.");
}
