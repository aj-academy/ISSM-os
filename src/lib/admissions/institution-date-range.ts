/**
 * Canonical institution-timezone date bounds for Admissions filters/reports.
 * Converts local civil day edges to UTC ISO for timestamptz queries.
 */
import { civilTodayInTimeZone, addCivilDays } from "@/lib/timetable/day-of-week";
import {
  civilDateTimeToUtcIso,
  isValidIanaTimeZone,
} from "@/lib/placement/institution-datetime";
import {
  ADMISSION_DATE_RANGE_PRESETS,
  type AdmissionDateRangePreset,
} from "@/lib/admissions/date-range-presets";

export type InstitutionDateRange = {
  fromIso: string | null;
  toIso: string | null;
  label: string;
  timeZone: string;
  usedFallbackUtc: boolean;
};

function resolveZone(timeZone: string | null | undefined): { zone: string; usedFallbackUtc: boolean } {
  const trimmed = timeZone?.trim() ?? "";
  if (trimmed && isValidIanaTimeZone(trimmed)) {
    return { zone: trimmed, usedFallbackUtc: false };
  }
  return { zone: "UTC", usedFallbackUtc: true };
}

function civilDayStartUtc(civilDate: string, zone: string): string {
  return civilDateTimeToUtcIso(`${civilDate}T00:00:00`, zone);
}

function civilDayEndUtc(civilDate: string, zone: string): string {
  const next = addCivilDays(civilDate, 1);
  const nextStartMs = Date.parse(civilDateTimeToUtcIso(`${next}T00:00:00`, zone));
  return new Date(nextStartMs - 1).toISOString();
}

function formatCivilLabel(civilDate: string): string {
  const [y, m, d] = civilDate.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function civilToday(zone: string, now: Date): string {
  // civilTodayInTimeZone uses "now"; tests pass a fixed now via Intl-independent override.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (!year || !month || !day) {
    return civilTodayInTimeZone(zone) ?? now.toISOString().slice(0, 10);
  }
  return `${year}-${month}-${day}`;
}

export type InstitutionDatePreset =
  | AdmissionDateRangePreset
  | "PREVIOUS_MONTH"
  | "THIS_MONTH";

/**
 * Resolve Today / Yesterday / Last 7 / Last 30 / This Month / Last Month / Custom
 * in the institution timezone, returning UTC ISO bounds for DB filters.
 */
export function resolveInstitutionDateRange(input: {
  preset: string;
  customFrom?: string | null;
  customTo?: string | null;
  timeZone?: string | null;
  now?: Date;
}): InstitutionDateRange {
  const { zone, usedFallbackUtc } = resolveZone(input.timeZone);
  const now = input.now ?? new Date();
  const today = civilToday(zone, now);
  const preset = input.preset;

  if (preset === "ALL") {
    return { fromIso: null, toIso: null, label: "All time", timeZone: zone, usedFallbackUtc };
  }

  if (preset === "CUSTOM") {
    const fromCivil = input.customFrom?.trim() || null;
    const toCivil = input.customTo?.trim() || null;
    if (!fromCivil || !toCivil || !/^\d{4}-\d{2}-\d{2}$/.test(fromCivil) || !/^\d{4}-\d{2}-\d{2}$/.test(toCivil)) {
      return resolveInstitutionDateRange({
        preset: "LAST_30_DAYS",
        timeZone: zone,
        now,
      });
    }
    const [start, end] = fromCivil <= toCivil ? [fromCivil, toCivil] : [toCivil, fromCivil];
    return {
      fromIso: civilDayStartUtc(start, zone),
      toIso: civilDayEndUtc(end, zone),
      label: `${formatCivilLabel(start)} – ${formatCivilLabel(end)}`,
      timeZone: zone,
      usedFallbackUtc,
    };
  }

  if (preset === "TODAY") {
    return {
      fromIso: civilDayStartUtc(today, zone),
      toIso: civilDayEndUtc(today, zone),
      label: "Today",
      timeZone: zone,
      usedFallbackUtc,
    };
  }

  if (preset === "YESTERDAY") {
    const y = addCivilDays(today, -1);
    return {
      fromIso: civilDayStartUtc(y, zone),
      toIso: civilDayEndUtc(y, zone),
      label: "Yesterday",
      timeZone: zone,
      usedFallbackUtc,
    };
  }

  if (preset === "LAST_7_DAYS") {
    const from = addCivilDays(today, -6);
    return {
      fromIso: civilDayStartUtc(from, zone),
      toIso: civilDayEndUtc(today, zone),
      label: `${formatCivilLabel(from)} – ${formatCivilLabel(today)}`,
      timeZone: zone,
      usedFallbackUtc,
    };
  }

  if (preset === "LAST_30_DAYS") {
    const from = addCivilDays(today, -29);
    return {
      fromIso: civilDayStartUtc(from, zone),
      toIso: civilDayEndUtc(today, zone),
      label: `${formatCivilLabel(from)} – ${formatCivilLabel(today)}`,
      timeZone: zone,
      usedFallbackUtc,
    };
  }

  if (preset === "THIS_MONTH") {
    const from = `${today.slice(0, 7)}-01`;
    return {
      fromIso: civilDayStartUtc(from, zone),
      toIso: civilDayEndUtc(today, zone),
      label: `${formatCivilLabel(from)} – ${formatCivilLabel(today)}`,
      timeZone: zone,
      usedFallbackUtc,
    };
  }

  if (preset === "LAST_MONTH" || preset === "PREVIOUS_MONTH") {
    const firstThisMonth = `${today.slice(0, 7)}-01`;
    const lastPrev = addCivilDays(firstThisMonth, -1);
    const firstPrev = `${lastPrev.slice(0, 7)}-01`;
    return {
      fromIso: civilDayStartUtc(firstPrev, zone),
      toIso: civilDayEndUtc(lastPrev, zone),
      label: `${formatCivilLabel(firstPrev)} – ${formatCivilLabel(lastPrev)}`,
      timeZone: zone,
      usedFallbackUtc,
    };
  }

  if (preset === "LAST_2_MONTHS" || preset === "LAST_3_MONTHS") {
    const monthsBack = preset === "LAST_2_MONTHS" ? 1 : 2;
    const [y, m] = today.split("-").map(Number);
    const startUtc = new Date(Date.UTC(y, m - 1 - monthsBack, 1));
    const from = `${startUtc.getUTCFullYear()}-${String(startUtc.getUTCMonth() + 1).padStart(2, "0")}-01`;
    return {
      fromIso: civilDayStartUtc(from, zone),
      toIso: civilDayEndUtc(today, zone),
      label: `${formatCivilLabel(from)} – ${formatCivilLabel(today)}`,
      timeZone: zone,
      usedFallbackUtc,
    };
  }

  // Unknown → Last 30 days
  if (!(ADMISSION_DATE_RANGE_PRESETS as readonly string[]).includes(preset)) {
    return resolveInstitutionDateRange({ preset: "LAST_30_DAYS", timeZone: zone, now });
  }
  return resolveInstitutionDateRange({ preset: "LAST_30_DAYS", timeZone: zone, now });
}
