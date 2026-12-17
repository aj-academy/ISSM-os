import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { SCHEDULING_READ_PAGE_CAP, shouldContinueBoundedRead } from "@/lib/academic-scheduling";
import type { ConflictEntry, ConflictException } from "@/lib/timetable/conflicts";
import { mondayOfCivilWeek, weekDates } from "@/lib/timetable/day-of-week";
import { resolveEffectiveOccurrences } from "@/lib/timetable/resolve";
import { getActiveStudentEnrolment } from "@/server/authz/academic-access";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { getFacultyAssignmentsFromSession } from "@/server/authz/academic-access";
import { getOwnStudentProfile } from "@/server/services/student-management/students";
import { loadTimetableClassLabels } from "@/server/services/timetable/labels";
import type { EffectiveOccurrence, IsoWeekday } from "@/types/timetable";

export type ResolvePublishedWeekOptions = {
  facultyAssignmentIds?: string[];
  sectionId?: string;
  campusId?: string | null;
  /** Manager calendar may include drafts for the selected Section. */
  statuses?: Array<"DRAFT" | "PUBLISHED">;
};

export async function resolvePublishedWeek(
  weekStartOrDate: string,
  options?: ResolvePublishedWeekOptions,
): Promise<EffectiveOccurrence[]> {
  const result = await resolveWeekWindow(weekStartOrDate, options);
  return result.occurrences;
}

async function resolveWeekWindow(
  weekStartOrDate: string,
  options?: ResolvePublishedWeekOptions,
): Promise<{ occurrences: EffectiveOccurrence[]; truncated: boolean }> {
  if (!isPublicSupabaseConfigured()) {
    return { occurrences: [], truncated: false };
  }
  const weekStart = mondayOfCivilWeek(weekStartOrDate);
  const dates = weekDates(weekStart);
  const supabase = await createAuthenticatedServerClient();
  const statuses = options?.statuses?.length ? options.statuses : (["PUBLISHED"] as const);

  const requestedIds = (options?.facultyAssignmentIds ?? []).filter(Boolean);
  let assignmentIds = requestedIds;
  let truncated = false;
  if (assignmentIds.length === 0 && options?.sectionId) {
    const loaded = await loadActiveSectionAssignmentIds(supabase, options.sectionId);
    assignmentIds = loaded.ids;
    truncated = loaded.truncated;
  }
  if ((requestedIds.length > 0 || options?.sectionId) && assignmentIds.length === 0) {
    return { occurrences: [], truncated };
  }

  const entryPageSize = 200;
  const entries: Array<{
    id: string;
    faculty_assignment_id: string;
    schedule_type: "WEEKLY" | "ONE_OFF";
    day_of_week: number | null;
    specific_date: string | null;
    effective_from: string | null;
    effective_to: string | null;
    start_time: string;
    end_time: string;
    room: string | null;
    status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  }> = [];
  const idGroups = assignmentIds.length > 0 ? chunkIds(assignmentIds, 100) : [[]];
  for (const group of idGroups) {
    for (let page = 1; page <= SCHEDULING_READ_PAGE_CAP; page += 1) {
      const from = (page - 1) * entryPageSize;
      const selectColumns =
        options?.campusId && group.length === 0
          ? "id, faculty_assignment_id, schedule_type, day_of_week, specific_date, effective_from, effective_to, start_time, end_time, room, status, faculty_assignments!inner(sections!inner(campus_id))"
          : "id, faculty_assignment_id, schedule_type, day_of_week, specific_date, effective_from, effective_to, start_time, end_time, room, status";
      let request = supabase
        .from("timetable_entries")
        .select(selectColumns)
        .in("status", [...statuses])
        .order("id", { ascending: true })
        .range(from, from + entryPageSize - 1);
      if (group.length > 0) request = request.in("faculty_assignment_id", group);
      else if (options?.campusId) {
        request = request.eq("faculty_assignments.sections.campus_id", options.campusId);
      }
      const { data, error } = await request;
      if (error) throw new AppError("INTERNAL_ERROR");
      entries.push(...((data ?? []) as unknown as typeof entries));
      const decision = shouldContinueBoundedRead({
        page,
        pageCap: SCHEDULING_READ_PAGE_CAP,
        pageCount: data?.length ?? 0,
        pageSize: entryPageSize,
        loaded: entries.length,
        total: null,
      });
      truncated = truncated || decision.truncated;
      if (!decision.continue) break;
    }
  }

  const mapped: ConflictEntry[] = (entries ?? []).map((row) => ({
    id: row.id,
    facultyAssignmentId: row.faculty_assignment_id,
    facultyProfileId: "",
    sectionId: "",
    scheduleType: row.schedule_type,
    dayOfWeek: row.day_of_week as IsoWeekday | null,
    specificDate: row.specific_date,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    startTime: row.start_time,
    endTime: row.end_time,
    room: row.room,
    status: row.status,
  }));

  const ids = mapped.map((row) => row.id);
  let exceptions: ConflictException[] = [];
  if (ids.length > 0) {
    const { data: exceptionRows, error: exceptionError } = await supabase
      .from("timetable_exceptions")
      .select("timetable_entry_id, exception_date, type, new_start_time, new_end_time, new_room")
      .in("timetable_entry_id", ids);
    if (exceptionError) {
      throw new AppError("INTERNAL_ERROR");
    }
    exceptions = (exceptionRows ?? []).map((row) => ({
      entryId: row.timetable_entry_id,
      date: row.exception_date,
      type: row.type,
      startTime: row.new_start_time,
      endTime: row.new_end_time,
      room: row.new_room,
    }));
  }

  const labels = await loadTimetableClassLabels(
    ids,
    mapped.map((row) => ({
      entryId: row.id,
      assignmentId: row.facultyAssignmentId,
    })),
  );
  return {
    occurrences: resolveEffectiveOccurrences({
      entries: mapped,
      exceptions,
      dates,
      labels,
      includeStatuses: [...statuses],
    }),
    truncated,
  };
}

export async function resolveOwnFacultyWeek(weekStartOrDate: string) {
  await requireRole(["FACULTY"]);
  // Flat assignment IDs only — request-scoped cache; labels via RPC (+ assignment gap fill).
  const assignments = await getFacultyAssignmentsFromSession();
  const facultyAssignmentIds = assignments.map((row) => String(row.id));
  if (facultyAssignmentIds.length === 0) {
    return [];
  }
  // Faculty My Timetable shows own DRAFT (assigned, not yet published) and PUBLISHED classes.
  // Students remain PUBLISHED-only. Draft save does not auto-publish (avoids emails).
  return resolvePublishedWeek(weekStartOrDate, {
    facultyAssignmentIds,
    statuses: ["DRAFT", "PUBLISHED"],
  });
}

export async function resolveOwnStudentWeek(weekStartOrDate: string) {
  await requireRole(["STUDENT"]);
  const profile = await getOwnStudentProfile();
  const enrolment = await getActiveStudentEnrolment(profile.id);
  if (!enrolment?.section_id) {
    return [];
  }
  return resolvePublishedWeek(weekStartOrDate, { sectionId: enrolment.section_id });
}

export async function resolveManagerWeek(
  weekStartOrDate: string,
  options?: { sectionId?: string; facultyAssignmentIds?: string[] },
) {
  const { requireTimetableManager } = await import("@/server/authz/timetable-access");
  await requireTimetableManager();
  const hasAssignments = Boolean(options?.facultyAssignmentIds?.length);
  // Scope to a selected Section or explicit authorized assignment set — never load institution-wide.
  if (!options?.sectionId && !hasAssignments) {
    return { occurrences: [], truncated: false };
  }
  return resolveWeekWindow(weekStartOrDate, {
    sectionId: options?.sectionId,
    facultyAssignmentIds: options?.facultyAssignmentIds,
    statuses: ["DRAFT", "PUBLISHED"],
  });
}

function chunkIds(ids: string[], size: number) {
  const groups: string[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    groups.push(ids.slice(index, index + size));
  }
  return groups;
}

async function loadActiveSectionAssignmentIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  sectionId: string,
) {
  const pageSize = 200;
  const ids: string[] = [];
  let truncated = false;
  for (let page = 1; page <= SCHEDULING_READ_PAGE_CAP; page += 1) {
    const from = (page - 1) * pageSize;
    const { data, error } = await supabase
      .from("faculty_assignments")
      .select("id")
      .eq("section_id", sectionId)
      .eq("status", "ACTIVE")
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new AppError("INTERNAL_ERROR");
    ids.push(...(data ?? []).map((row) => String(row.id)));
    const decision = shouldContinueBoundedRead({
      page,
      pageCap: SCHEDULING_READ_PAGE_CAP,
      pageCount: data?.length ?? 0,
      pageSize,
      loaded: ids.length,
      total: null,
    });
    truncated = decision.truncated;
    if (!decision.continue) break;
  }
  return { ids, truncated };
}
