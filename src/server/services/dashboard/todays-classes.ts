import "server-only";

import {
  resolveOwnFacultyWeek,
  resolvePublishedWeek,
} from "@/server/services/timetable/resolve";
import { institutionCivilToday } from "@/server/services/timetable/timezone";
import type { TodaysClassSummary, TodaysClassesMetric } from "@/types/dashboard";
import type { EffectiveOccurrence } from "@/types/timetable";

export function emptyTodaysClasses(): TodaysClassesMetric {
  return { timezoneConfigured: false, count: null, classes: [] };
}

function summarizeTodays(today: string, week: EffectiveOccurrence[]): TodaysClassesMetric {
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
    return summarizeTodays(today, week);
  } catch {
    // Keep dashboard usable if timetable resolution fails.
    return { timezoneConfigured: true, count: null, classes: [] };
  }
}

/** Faculty dashboard: own DRAFT+PUBLISHED periods with the same label path as My Timetable. */
export async function loadOwnFacultyTodaysClassesMetric(
  institutionId: string,
): Promise<TodaysClassesMetric> {
  const today = await institutionCivilToday(institutionId);
  if (!today) {
    return emptyTodaysClasses();
  }
  try {
    const week = await resolveOwnFacultyWeek(today);
    return summarizeTodays(today, week);
  } catch {
    return { timezoneConfigured: true, count: null, classes: [] };
  }
}
