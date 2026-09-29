import { assessmentInstantToFormParts } from "@/lib/academic/assessment-form";
import {
  assessmentCivilDate,
  assessmentRelativeDayLabel,
  isCompletionPendingAssessment,
  isUpcomingAssessment,
  type AssessmentRelativeDayLabel,
  type AssessmentTimingFields,
} from "@/lib/academic/assessment-upcoming";
import type { AssessmentListItem } from "@/lib/academic/assessment-ui";
import { isCivilDate } from "@/lib/academic/faculty-access";
import {
  addCivilDays,
  mondayOfCivilWeek,
  weekDates,
} from "@/lib/timetable/day-of-week";
import type { AcademicAssessmentStatus, AcademicAssessmentType } from "@/types/academic-assessments";

/** Staff operational list presets. Derived filters — never stored statuses. */
export const ASSESSMENT_OPS_VIEWS = [
  "all",
  "today",
  "week",
  "upcoming",
  "pending",
  "completed",
  "cancelled",
] as const;

export type AssessmentOpsView = (typeof ASSESSMENT_OPS_VIEWS)[number];

export const ASSESSMENT_OPS_VIEW_LABELS: Record<AssessmentOpsView, string> = {
  all: "All",
  today: "Today",
  week: "This Week",
  upcoming: "Upcoming",
  pending: "Completion Pending",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** Faculty operational presets (no Cancelled chip — they cannot cancel). */
export const FACULTY_ASSESSMENT_OPS_VIEWS = [
  "all",
  "upcoming",
  "pending",
  "completed",
] as const satisfies readonly AssessmentOpsView[];

export const ASSESSMENT_CALENDAR_MODES = ["list", "month"] as const;
export type AssessmentCalendarMode = (typeof ASSESSMENT_CALENDAR_MODES)[number];

/** Display entry for month/list calendar surfaces. No Marks fields. */
export type AssessmentCalendarEntry = {
  id: string;
  title: string;
  assessmentType: AcademicAssessmentType;
  status: AcademicAssessmentStatus;
  subjectLabel: string;
  sectionLabel: string;
  startsAt: string;
  endsAt: string | null;
  civilDate: string | null;
  dayLabel: AssessmentRelativeDayLabel | null;
  completionPending: boolean;
};

export type AssessmentCalendarDay = {
  date: string;
  entries: AssessmentCalendarEntry[];
};

export type AssessmentMonthGrid = {
  yearMonth: string;
  days: AssessmentCalendarDay[];
};

export function toAssessmentCalendarEntry(
  item: AssessmentListItem & Partial<AssessmentTimingFields>,
  nowIso: string,
  timeZone: string | null,
): AssessmentCalendarEntry {
  const timing = {
    status: item.status,
    startsAt: item.startsAt,
    endsAt: item.endsAt ?? null,
  };
  return {
    id: item.id,
    title: item.title,
    assessmentType: item.assessmentType,
    status: item.status,
    subjectLabel: item.subjectLabel,
    sectionLabel: item.sectionLabel,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    civilDate: assessmentCivilDate(item.startsAt, timeZone),
    dayLabel: assessmentRelativeDayLabel(timing, nowIso, timeZone),
    completionPending: isCompletionPendingAssessment(timing, nowIso),
  };
}

export function parseAssessmentOpsView(value: unknown): AssessmentOpsView {
  return (ASSESSMENT_OPS_VIEWS as readonly string[]).includes(String(value))
    ? (value as AssessmentOpsView)
    : "all";
}

export function parseAssessmentCalendarMode(value: unknown): AssessmentCalendarMode {
  return value === "month" ? "month" : "list";
}

export function assessmentOpsViewHref(
  basePath: string,
  currentQuery: URLSearchParams | Record<string, string>,
  ops: AssessmentOpsView,
  mode: AssessmentCalendarMode = "list",
) {
  const query =
    currentQuery instanceof URLSearchParams
      ? new URLSearchParams(currentQuery)
      : new URLSearchParams(currentQuery);
  if (ops === "all") query.delete("ops");
  else query.set("ops", ops);
  if (mode === "list") query.delete("layout");
  else query.set("layout", mode);
  query.delete("page");
  const qs = query.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

function civilToday(nowIso: string, timeZone: string | null) {
  return assessmentCivilDate(nowIso, timeZone);
}

export function assessmentInOpsView(
  item: Pick<AssessmentListItem, "status" | "startsAt" | "endsAt">,
  ops: AssessmentOpsView,
  nowIso: string,
  timeZone: string | null,
) {
  const timing = { status: item.status, startsAt: item.startsAt, endsAt: item.endsAt };
  switch (ops) {
    case "all":
      return true;
    case "upcoming":
      return isUpcomingAssessment(timing, nowIso);
    case "pending":
      return isCompletionPendingAssessment(timing, nowIso);
    case "completed":
      return item.status === "COMPLETED";
    case "cancelled":
      return item.status === "CANCELLED";
    case "today": {
      const today = civilToday(nowIso, timeZone);
      const date = assessmentCivilDate(item.startsAt, timeZone);
      return Boolean(today && date === today);
    }
    case "week": {
      const today = civilToday(nowIso, timeZone);
      if (!today) return false;
      const monday = mondayOfCivilWeek(today);
      const sunday = addCivilDays(monday, 6);
      const date = assessmentCivilDate(item.startsAt, timeZone);
      return Boolean(date && date >= monday && date <= sunday);
    }
    default:
      return true;
  }
}

export function filterAssessmentsByOpsView(
  items: readonly AssessmentListItem[],
  ops: AssessmentOpsView,
  nowIso: string,
  timeZone: string | null,
) {
  const filtered = items.filter((item) => assessmentInOpsView(item, ops, nowIso, timeZone));
  const direction = ops === "upcoming" || ops === "today" || ops === "week" ? 1 : -1;
  return [...filtered].sort((a, b) => direction * (Date.parse(a.startsAt) - Date.parse(b.startsAt)));
}

export function summarizeAssessmentOps(
  items: readonly AssessmentListItem[],
  nowIso: string,
  timeZone: string | null,
) {
  return {
    today: items.filter((item) => assessmentInOpsView(item, "today", nowIso, timeZone)).length,
    week: items.filter((item) => assessmentInOpsView(item, "week", nowIso, timeZone)).length,
    upcoming: items.filter((item) => isUpcomingAssessment(item, nowIso)).length,
    pending: items.filter((item) => isCompletionPendingAssessment(item, nowIso)).length,
    completed: items.filter((item) => item.status === "COMPLETED").length,
    cancelled: items.filter((item) => item.status === "CANCELLED").length,
  };
}

/** Group calendar entries by civil date (unknown dates go under ""). */
export function groupAssessmentCalendarByDay(
  entries: readonly AssessmentCalendarEntry[],
): AssessmentCalendarDay[] {
  const map = new Map<string, AssessmentCalendarEntry[]>();
  for (const entry of entries) {
    const key = entry.civilDate ?? "";
    const bucket = map.get(key) ?? [];
    bucket.push(entry);
    map.set(key, bucket);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, dayEntries]) => ({
      date,
      entries: [...dayEntries].sort((x, y) => Date.parse(x.startsAt) - Date.parse(y.startsAt)),
    }));
}

/** Build a month grid (1..last day) for the civil month of `anchorDate` (YYYY-MM-DD). */
export function buildAssessmentMonthGrid(
  entries: readonly AssessmentCalendarEntry[],
  anchorDate: string,
): AssessmentMonthGrid | null {
  if (!isCivilDate(anchorDate)) return null;
  const yearMonth = anchorDate.slice(0, 7);
  const first = `${yearMonth}-01`;
  const nextMonth = addCivilDays(first, 32).slice(0, 7) + "-01";
  const last = addCivilDays(nextMonth, -1);
  const byDate = new Map(groupAssessmentCalendarByDay(entries).map((d) => [d.date, d.entries]));
  const days: AssessmentCalendarDay[] = [];
  for (let cursor = first; cursor <= last; cursor = addCivilDays(cursor, 1)) {
    days.push({ date: cursor, entries: byDate.get(cursor) ?? [] });
  }
  return { yearMonth, days };
}

export function assessmentMonthAnchor(nowIso: string, timeZone: string | null, monthParam?: string) {
  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) return `${monthParam}-01`;
  const today = civilToday(nowIso, timeZone);
  if (today) return today;
  const fromParts = assessmentInstantToFormParts(nowIso, timeZone).date;
  return fromParts || null;
}

export function weekStripDates(nowIso: string, timeZone: string | null) {
  const today = civilToday(nowIso, timeZone);
  if (!today) return [];
  return weekDates(mondayOfCivilWeek(today));
}
