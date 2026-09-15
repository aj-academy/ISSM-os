import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import type { ConflictEntry, ConflictException } from "@/lib/timetable/conflicts";
import { mondayOfCivilWeek, weekDates } from "@/lib/timetable/day-of-week";
import { resolveEffectiveOccurrences } from "@/lib/timetable/resolve";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadTimetableClassLabels } from "@/server/services/timetable/labels";
import type { EffectiveOccurrence, IsoWeekday } from "@/types/timetable";

export async function resolvePublishedWeek(weekStartOrDate: string): Promise<EffectiveOccurrence[]> {
  if (!isPublicSupabaseConfigured()) {
    return [];
  }
  const weekStart = mondayOfCivilWeek(weekStartOrDate);
  const dates = weekDates(weekStart);
  const supabase = await createAuthenticatedServerClient();
  const { data: entries, error } = await supabase
    .from("timetable_entries")
    .select(
      "id, faculty_assignment_id, schedule_type, day_of_week, specific_date, effective_from, effective_to, start_time, end_time, room, status",
    )
    .eq("status", "PUBLISHED")
    .limit(400);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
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

  const labels = await loadTimetableClassLabels(ids);
  return resolveEffectiveOccurrences({ entries: mapped, exceptions, dates, labels });
}

export async function resolveOwnFacultyWeek(weekStartOrDate: string) {
  await requireRole(["FACULTY"]);
  return resolvePublishedWeek(weekStartOrDate);
}

export async function resolveOwnStudentWeek(weekStartOrDate: string) {
  await requireRole(["STUDENT"]);
  return resolvePublishedWeek(weekStartOrDate);
}

export async function resolveManagerWeek(weekStartOrDate: string) {
  const { requireTimetableManager } = await import("@/server/authz/timetable-access");
  await requireTimetableManager();
  return resolvePublishedWeek(weekStartOrDate);
}
