import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";
import { mondayOfCivilWeek } from "@/lib/timetable/day-of-week";
import type { TimetableListQuery, TimetableScheduleType, TimetableStatus } from "@/types/timetable";

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.floor(parsed);
}

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}

export function parseTimetableQuery(input: Record<string, string | string[] | undefined>): TimetableListQuery {
  const statusRaw = first(input.status);
  const scheduleRaw = first(input.scheduleType);
  const status = statusRaw === "DRAFT" || statusRaw === "PUBLISHED" || statusRaw === "ARCHIVED" || statusRaw === "ALL"
    ? (statusRaw as TimetableStatus | "ALL")
    : "ALL";
  const scheduleType = scheduleRaw === "WEEKLY" || scheduleRaw === "ONE_OFF" || scheduleRaw === "ALL"
    ? (scheduleRaw as TimetableScheduleType | "ALL")
    : "ALL";
  return {
    page: toPositiveInt(first(input.page), DEFAULT_PAGE),
    pageSize: Math.min(MAX_PAGE_SIZE, toPositiveInt(first(input.pageSize), DEFAULT_PAGE_SIZE)),
    programmeId: first(input.programmeId),
    batchId: first(input.batchId),
    semesterId: first(input.semesterId),
    sectionId: first(input.sectionId),
    subjectId: first(input.subjectId),
    facultyProfileId: first(input.facultyProfileId),
    status,
    scheduleType,
    date: first(input.date),
  };
}

export function parseWeekStart(input: Record<string, string | string[] | undefined>, fallbackDate?: string) {
  const raw = typeof input.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.week)
    ? input.week
    : fallbackDate;
  if (!raw) {
    return null;
  }
  return mondayOfCivilWeek(raw);
}

export function parseTimetableContext(input: Record<string, string | string[] | undefined>): {
  programmeId: string;
  academicYearId: string;
  sectionId: string;
  view: "day" | "week" | "month";
} {
  const viewRaw = first(input.view);
  const view: "day" | "week" | "month" =
    viewRaw === "day" || viewRaw === "week" || viewRaw === "month" ? viewRaw : "week";
  return {
    programmeId: first(input.programmeId) ?? "",
    academicYearId: first(input.academicYearId) ?? "",
    sectionId: first(input.sectionId) ?? "",
    view,
  };
}
