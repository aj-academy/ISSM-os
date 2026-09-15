import "server-only";

import { AppError } from "@/lib/errors/app-error";
import type { ConflictEntry, ConflictException } from "@/lib/timetable/conflicts";
import { findPublishConflicts, findRescheduleConflicts } from "@/lib/timetable/conflicts";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { IsoWeekday, TimetableConflict } from "@/types/timetable";

type AssignmentRow = {
  id: string;
  faculty_profile_id: string;
  section_id: string;
};

export async function loadPublishedConflictSet(institutionId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data: entries, error } = await supabase
    .from("timetable_entries")
    .select(
      "id, faculty_assignment_id, schedule_type, day_of_week, specific_date, effective_from, effective_to, start_time, end_time, room, status",
    )
    .eq("institution_id", institutionId)
    .eq("status", "PUBLISHED")
    .limit(1000);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  const assignmentIds = [...new Set((entries ?? []).map((row) => String(row.faculty_assignment_id)))];
  const assignments = new Map<string, AssignmentRow>();
  if (assignmentIds.length > 0) {
    const { data: assignmentRows, error: assignmentError } = await supabase
      .from("faculty_assignments")
      .select("id, faculty_profile_id, section_id")
      .in("id", assignmentIds);
    if (assignmentError) {
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of assignmentRows ?? []) {
      assignments.set(row.id, row as AssignmentRow);
    }
  }
  const mapped: ConflictEntry[] = (entries ?? [])
    .map((row) => {
      const assignment = assignments.get(String(row.faculty_assignment_id));
      if (!assignment) return null;
      return {
        id: row.id,
        facultyAssignmentId: row.faculty_assignment_id,
        facultyProfileId: assignment.faculty_profile_id,
        sectionId: assignment.section_id,
        scheduleType: row.schedule_type,
        dayOfWeek: row.day_of_week as IsoWeekday | null,
        specificDate: row.specific_date,
        effectiveFrom: row.effective_from,
        effectiveTo: row.effective_to,
        startTime: row.start_time,
        endTime: row.end_time,
        room: row.room,
        status: row.status,
      } satisfies ConflictEntry;
    })
    .filter((row): row is ConflictEntry => Boolean(row));

  const entryIds = mapped.map((row) => row.id);
  let exceptions: ConflictException[] = [];
  if (entryIds.length > 0) {
    const { data: exceptionRows, error: exceptionError } = await supabase
      .from("timetable_exceptions")
      .select("timetable_entry_id, exception_date, type, new_start_time, new_end_time, new_room")
      .in("timetable_entry_id", entryIds);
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
  return { published: mapped, exceptions };
}

export function throwIfConflicts(conflicts: TimetableConflict[]) {
  if (conflicts.length === 0) {
    return;
  }
  throw new AppError("CONFLICT", conflicts[0].message);
}

export async function assertNoPublishConflicts(candidate: ConflictEntry, institutionId: string) {
  const { published, exceptions } = await loadPublishedConflictSet(institutionId);
  throwIfConflicts(findPublishConflicts(candidate, published, exceptions));
}

export async function assertNoRescheduleConflicts(input: {
  parent: ConflictEntry;
  date: string;
  startTime: string;
  endTime: string;
  room: string | null;
  institutionId: string;
}) {
  const { published, exceptions } = await loadPublishedConflictSet(input.institutionId);
  throwIfConflicts(
    findRescheduleConflicts({
      parent: input.parent,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      room: input.room,
      published,
      exceptions,
    }),
  );
}
