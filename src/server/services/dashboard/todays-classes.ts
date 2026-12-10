import "server-only";

import { resolvePublishedWeek } from "@/server/services/timetable/resolve";
import { institutionCivilToday } from "@/server/services/timetable/timezone";
import type { TodaysClassSummary, TodaysClassesMetric } from "@/types/dashboard";

export function emptyTodaysClasses(): TodaysClassesMetric {
  return { timezoneConfigured: false, count: null, classes: [] };
}

export async function loadTodaysClassesMetric(
  institutionId: string,
  campusId?: string | null,
): Promise<TodaysClassesMetric> {
  const today = await institutionCivilToday(institutionId);
  if (!today) {
    return emptyTodaysClasses();
  }
  try {
    const week = await resolvePublishedWeek(today, campusId ? { campusId } : undefined);
    const todays = week
      .filter((row) => row.date === today && row.status !== "CANCELLED")
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    const classes: TodaysClassSummary[] = todays.slice(0, 8).map((row) => ({
      startTime: row.startTime,
      endTime: row.endTime,
      subjectName: row.subjectName,
      sectionName: row.sectionName,
      facultyName: row.facultyName,
    }));
    return { timezoneConfigured: true, count: todays.length, classes };
  } catch {
    // Keep dashboard usable if timetable resolution fails.
    return { timezoneConfigured: true, count: null, classes: [] };
  }
}
