import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { SCHEDULING_READ_PAGE_CAP, shouldContinueBoundedRead } from "@/lib/academic-scheduling";
import { MAX_PAGE_SIZE } from "@/lib/pagination";
import { parseTimetableContext, parseTimetableQuery, parseWeekStart } from "@/lib/timetable-query";
import { requireTimetableManager } from "@/server/authz/timetable-access";
import { listTimetableEntries } from "@/server/services/timetable/entries";
import { listTimetableAssignmentOptions } from "@/server/services/timetable/options";
import { resolveManagerWeek } from "@/server/services/timetable/resolve";

async function collectTimetablePages(
  query: Parameters<typeof listTimetableEntries>[0],
) {
  const items: Awaited<ReturnType<typeof listTimetableEntries>>["items"] = [];
  let truncated = false;
  for (let page = 1; page <= SCHEDULING_READ_PAGE_CAP; page += 1) {
    const list = await listTimetableEntries({ ...query, page, pageSize: MAX_PAGE_SIZE });
    items.push(...list.items);
    const decision = shouldContinueBoundedRead({
      page,
      pageCap: SCHEDULING_READ_PAGE_CAP,
      pageCount: list.items.length,
      pageSize: MAX_PAGE_SIZE,
      loaded: items.length,
      total: list.total,
    });
    truncated = decision.truncated;
    if (!decision.continue) break;
  }
  return { items, truncated };
}

/** Standalone Timetable page loader — calendar-first, no scheduling wizard required. */
export async function loadTimetableManagerWorkspace(
  searchParams: Record<string, string | string[] | undefined>,
) {
  await requireTimetableManager();
  const configured = isPublicSupabaseConfigured();
  const context = parseTimetableContext(searchParams);
  const weekStart =
    parseWeekStart(searchParams, new Date().toISOString().slice(0, 10)) ??
    new Date().toISOString().slice(0, 10);

  let loadError: string | undefined;
  let items: Awaited<ReturnType<typeof listTimetableEntries>>["items"] = [];
  let assignments: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["assignments"] = [];
  let masters: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["masters"] | null = null;
  let week: Awaited<ReturnType<typeof resolveManagerWeek>>["occurrences"] = [];
  let readLimitNotice: string | undefined;

  if (configured) {
    try {
      const options = await listTimetableAssignmentOptions(
        context.sectionId ? { sectionId: context.sectionId } : undefined,
      );
      assignments = options.assignments;
      masters = options.masters;

      if (context.sectionId) {
        const timetableQuery = parseTimetableQuery(searchParams);
        const [listEntries, weekRows] = await Promise.all([
          collectTimetablePages({
            ...timetableQuery,
            status: "ALL",
            scheduleType: "ALL",
            sectionId: context.sectionId,
            programmeId: context.programmeId || undefined,
          }),
          resolveManagerWeek(weekStart, { sectionId: context.sectionId }),
        ]);
        items = listEntries.items;
        week = weekRows.occurrences;
        if (listEntries.truncated || options.truncated) {
          readLimitNotice = "Timetable records reached the 500-row read limit for this class.";
        }
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Unable to load timetable.";
    }
  }

  return {
    configured,
    loadError,
    readLimitNotice,
    items,
    assignments,
    masters,
    week,
    weekStart,
    programmeId: context.programmeId ?? "",
    academicYearId: context.academicYearId ?? "",
    sectionId: context.sectionId ?? "",
    view: context.view ?? "week",
  };
}
