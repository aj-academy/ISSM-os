import "server-only";

import { resolvePublishedWeek } from "@/server/services/timetable/resolve";
import { institutionCivilToday } from "@/server/services/timetable/timezone";
import type { TodaysClassesMetric } from "@/types/dashboard";

export function emptyTodaysClasses(): TodaysClassesMetric {
  return { timezoneConfigured: false, count: null };
}

export async function loadTodaysClassesMetric(institutionId: string): Promise<TodaysClassesMetric> {
  const today = await institutionCivilToday(institutionId);
  if (!today) {
    return emptyTodaysClasses();
  }
  const week = await resolvePublishedWeek(today);
  const count = week.filter((row) => row.date === today && row.status !== "CANCELLED").length;
  return { timezoneConfigured: true, count };
}
