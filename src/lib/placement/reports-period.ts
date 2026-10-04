import { addCivilDays, mondayOfCivilWeek } from "@/lib/timetable/day-of-week";
import { isCivilDate } from "@/lib/placement/reports-query";
import {
  PLACEMENT_REPORT_DATE_RANGE_ERROR,
  type PlacementReportPeriod,
  type PlacementReportsPageQuery,
} from "@/lib/placement/reports-page-query";

const SHORT_MONTHS = [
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

const FULL_MONTHS = [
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

const YEAR_MONTH_RE = /^(\d{4})-(\d{2})$/;

export function isYearMonth(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = YEAR_MONTH_RE.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

export function shiftCivilMonth(yearMonth: string, delta: number): string {
  const match = YEAR_MONTH_RE.exec(yearMonth);
  if (!match) {
    throw new Error("Month must be YYYY-MM.");
  }
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1 + delta, 1));
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  return `${utc.getUTCFullYear()}-${month}`;
}

/** Inclusive civil bounds for a calendar month. February and year edges use UTC date math. */
export function monthCivilRange(yearMonth: string): { dateFrom: string; dateTo: string } {
  if (!isYearMonth(yearMonth)) {
    throw new Error("Month must be YYYY-MM.");
  }
  const [year, month] = yearMonth.split("-").map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    dateFrom: `${yearMonth}-01`,
    dateTo: `${yearMonth}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function weekCivilRange(monday: string): { dateFrom: string; dateTo: string } {
  const start = mondayOfCivilWeek(monday);
  return { dateFrom: start, dateTo: addCivilDays(start, 6) };
}

function splitCivil(date: string): [number, number, number] {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return [year, month, day];
}

export function formatPlacementCivilDate(date: string): string {
  const [year, month, day] = splitCivil(date);
  return `${day} ${SHORT_MONTHS[month - 1] ?? ""} ${year}`;
}

/** Monday–Sunday label. Same year keeps one year; a year boundary shows both. */
export function formatPlacementWeekLabel(monday: string): string {
  const start = mondayOfCivilWeek(monday);
  const end = addCivilDays(start, 6);
  const [y1, m1, d1] = splitCivil(start);
  const [y2, m2, d2] = splitCivil(end);
  const left = `${d1} ${SHORT_MONTHS[m1 - 1] ?? ""}`;
  const right = `${d2} ${SHORT_MONTHS[m2 - 1] ?? ""}`;
  if (y1 === y2) return `${left} – ${right} ${y1}`;
  return `${left} ${y1} – ${right} ${y2}`;
}

export function formatPlacementMonthLabel(yearMonth: string): string {
  const match = YEAR_MONTH_RE.exec(yearMonth);
  if (!match) return yearMonth;
  const month = FULL_MONTHS[Number(match[2]) - 1] ?? yearMonth;
  return `${month} ${match[1]}`;
}

export function formatPlacementPeriodLabel(query: Pick<
  PlacementReportsPageQuery,
  "period" | "week" | "month" | "dateFrom" | "dateTo"
>): string {
  if (query.period === "week" && query.week) return formatPlacementWeekLabel(query.week);
  if (query.period === "month" && query.month) return formatPlacementMonthLabel(query.month);
  if (query.period === "custom") {
    if (query.dateFrom && query.dateTo) {
      return `${formatPlacementCivilDate(query.dateFrom)} – ${formatPlacementCivilDate(query.dateTo)}`;
    }
    if (query.dateFrom) return `From ${formatPlacementCivilDate(query.dateFrom)}`;
    if (query.dateTo) return `To ${formatPlacementCivilDate(query.dateTo)}`;
    return "Custom";
  }
  return "All Time";
}

export function placementReportPeriodFileToken(query: Pick<
  PlacementReportsPageQuery,
  "period" | "week" | "month" | "dateFrom" | "dateTo"
>): string {
  if (query.period === "month" && query.month && isYearMonth(query.month)) {
    return formatPlacementMonthLabel(query.month).replace(/\s+/g, "_");
  }
  if (query.period === "all") return "All_Time";
  if (query.dateFrom && query.dateTo) return `${query.dateFrom}_to_${query.dateTo}`;
  if (query.dateFrom) return `from_${query.dateFrom}`;
  if (query.dateTo) return `to_${query.dateTo}`;
  return query.period === "custom" ? "Custom" : "All_Time";
}

/**
 * Resolve the selected period into the existing civil dateFrom/dateTo filter.
 * Week and month always win over raw dates. All Time clears them.
 */
export function applyPlacementReportPeriod(
  query: PlacementReportsPageQuery,
  todayCivil: string,
): PlacementReportsPageQuery {
  const today = isCivilDate(todayCivil) ? todayCivil : "1970-01-01";
  if (query.period === "all") {
    return { ...query, dateFrom: null, dateTo: null, dateError: null, week: null, month: null };
  }
  if (query.period === "week") {
    const monday = mondayOfCivilWeek(query.week && isCivilDate(query.week) ? query.week : today);
    const range = weekCivilRange(monday);
    return { ...query, week: monday, month: null, ...range, dateError: null };
  }
  if (query.period === "month") {
    const month = query.month && isYearMonth(query.month) ? query.month : today.slice(0, 7);
    const range = monthCivilRange(month);
    return { ...query, month, week: null, ...range, dateError: null };
  }
  const dateError =
    query.dateFrom && query.dateTo && query.dateFrom > query.dateTo
      ? PLACEMENT_REPORT_DATE_RANGE_ERROR
      : null;
  return { ...query, week: null, month: null, dateError };
}

export type { PlacementReportPeriod };
