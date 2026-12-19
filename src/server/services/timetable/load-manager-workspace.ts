import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { SCHEDULING_READ_PAGE_CAP, shouldContinueBoundedRead } from "@/lib/academic-scheduling";
import { MAX_PAGE_SIZE } from "@/lib/pagination";
import { DEFAULT_INSTITUTION_TIMEZONE, todayCivilDate } from "@/lib/timetable/day-of-week";
import type { StaffTimetableHistoryResult, StaffTimetableOption } from "@/lib/timetable/staff-history";
import { parseTimetableContext, parseTimetableQuery, parseWeekStart } from "@/lib/timetable-query";
import { requireTimetableManager } from "@/server/authz/timetable-access";
import { listTimetableEntries } from "@/server/services/timetable/entries";
import { listTimetableAssignmentOptions } from "@/server/services/timetable/options";
import { resolveManagerWeek } from "@/server/services/timetable/resolve";
import { loadStaffTimetableHistory } from "@/server/services/timetable/staff-history";
import { institutionCivilToday } from "@/server/services/timetable/timezone";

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
  const session = await requireTimetableManager();
  const configured = isPublicSupabaseConfigured();
  const context = parseTimetableContext(searchParams);
  const civilToday = configured
    ? ((await institutionCivilToday(session.user.institution_id)) ??
      todayCivilDate(DEFAULT_INSTITUTION_TIMEZONE))
    : todayCivilDate(DEFAULT_INSTITUTION_TIMEZONE);
  const weekStart = parseWeekStart(searchParams, civilToday) ?? parseWeekStart({}, civilToday)!;

  let loadError: string | undefined;
  let items: Awaited<ReturnType<typeof listTimetableEntries>>["items"] = [];
  let assignments: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["assignments"] = [];
  let staffOptions: StaffTimetableOption[] = [];
  let masters: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["masters"] | null = null;
  let week: Awaited<ReturnType<typeof resolveManagerWeek>>["occurrences"] = [];
  let staffHistory: StaffTimetableHistoryResult | null = null;
  let readLimitNotice: string | undefined;
  let activeStaffId = context.staffId;
  let campusName: string | null = null;
  let isAdmin = false;

  if (configured) {
    try {
      const options = await listTimetableAssignmentOptions(
        context.sectionId ? { sectionId: context.sectionId } : undefined,
      );
      campusName = options.campusName;
      isAdmin = options.isAdmin;
      const mergedAssignments = new Map(
        options.allAssignments.map((row) => [row.id, row] as const),
      );
      for (const row of options.assignments) {
        if (!mergedAssignments.has(row.id)) mergedAssignments.set(row.id, row);
      }
      assignments = [...mergedAssignments.values()];
      masters = options.masters;
      staffOptions = options.staffOptions;

      // Clear stale/invalid staff selection against the active scope filters.
      // Admins may inspect any campus-authorized faculty even before that faculty has section mappings.
      const validStaff = staffOptions.find((row) => {
        if (row.id !== activeStaffId) return false;
        if (options.isAdmin) return true;
        if (context.sectionId && !row.sectionIds.includes(context.sectionId)) return false;
        if (context.academicYearId && !row.academicYearIds.includes(context.academicYearId)) {
          return false;
        }
        if (context.programmeId && !row.programmeIds.includes(context.programmeId)) {
          return false;
        }
        return true;
      });
      if (!validStaff) {
        activeStaffId = "";
      }

      if (activeStaffId) {
        const staffLoaded = await loadStaffTimetableHistory({
          staffId: activeStaffId,
          weekStart,
          selectedDate: context.date || null,
          programmeId: context.programmeId || undefined,
          academicYearId: context.academicYearId || undefined,
          sectionId: context.sectionId || undefined,
          staffOptions,
          allAssignments: options.allAssignments,
          academicYears: masters?.academicYears ?? [],
        });
        week = staffLoaded.occurrences;
        staffHistory = staffLoaded.history;
        if (context.sectionId) {
          const timetableQuery = parseTimetableQuery(searchParams);
          const listEntries = await collectTimetablePages({
            ...timetableQuery,
            status: "ALL",
            scheduleType: "ALL",
            sectionId: context.sectionId,
            programmeId: context.programmeId || undefined,
          });
          items = listEntries.items;
          if (listEntries.truncated || options.truncated || staffLoaded.truncated) {
            readLimitNotice = "Timetable records reached the 500-row read limit for this view.";
          }
        } else if (options.truncated || staffLoaded.truncated) {
          readLimitNotice = "Timetable records reached the 500-row read limit for this staff view.";
        }
      } else if (context.sectionId) {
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
        if (listEntries.truncated || options.truncated || weekRows.truncated) {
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
    staffOptions,
    masters,
    week,
    weekStart,
    selectedDate: context.date,
    programmeId: context.programmeId ?? "",
    academicYearId: context.academicYearId ?? "",
    sectionId: context.sectionId ?? "",
    staffId: activeStaffId,
    staffHistory,
    view: context.view,
    campusName,
    isAdmin,
  };
}
