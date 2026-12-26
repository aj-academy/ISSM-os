import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { weeklyAppliesOnDate } from "@/lib/timetable/conflicts";
import {
  timetableCancelSchema,
  timetableRescheduleSchema,
  zodFieldErrors,
} from "@/lib/validation/timetable";
import { assertAssignmentManageable, loadTimetableEntry, requireTimetableManager } from "@/server/authz/timetable-access";
import { loadAssignableFacultyAssignment } from "@/server/services/timetable/assignment-guard";
import { contextFromAtomicResult, exceptionFromAtomic, invokeAtomicTimetableRpc } from "@/server/services/timetable/atomic";
import { assertNoRescheduleConflicts } from "@/server/services/timetable/conflict-load";
import type { IsoWeekday } from "@/types/timetable";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

async function loadParentForException(entryId: string, institutionId: string) {
  const entry = await loadTimetableEntry(entryId);
  if (entry.status !== "PUBLISHED") {
    throw new AppError("VALIDATION_ERROR", "Exceptions apply to published weekly timetable only.");
  }
  if (entry.schedule_type !== "WEEKLY") {
    throw new AppError("VALIDATION_ERROR", "Cancel and reschedule apply to weekly occurrences.");
  }
  const assignment = await loadAssignableFacultyAssignment(entry.faculty_assignment_id, institutionId);
  await assertAssignmentManageable(assignment);
  return { entry, assignment };
}

function assertExceptionDateMatchesWeekly(entry: {
  schedule_type: string;
  day_of_week: number | null;
  effective_from: string | null;
  effective_to: string | null;
  start_time: string;
  end_time: string;
  room: string | null;
  faculty_assignment_id: string;
  id: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
}, date: string) {
  const applies = weeklyAppliesOnDate(
    {
      id: entry.id,
      facultyAssignmentId: entry.faculty_assignment_id,
      facultyProfileId: "",
      sectionId: "",
      scheduleType: "WEEKLY",
      dayOfWeek: entry.day_of_week as IsoWeekday | null,
      specificDate: null,
      effectiveFrom: entry.effective_from,
      effectiveTo: entry.effective_to,
      startTime: entry.start_time,
      endTime: entry.end_time,
      room: entry.room,
      status: entry.status,
    },
    date,
  );
  if (!applies) {
    throw new AppError("VALIDATION_ERROR", "That date is not an occurrence of this weekly class.");
  }
}

export async function cancelTimetableOccurrence(input: unknown) {
  requireConfigured();
  const session = await requireTimetableManager();
  const parsed = timetableCancelSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const { entry, assignment } = await loadParentForException(
    parsed.data.timetableEntryId,
    session.user.institution_id,
  );
  assertExceptionDateMatchesWeekly(entry, parsed.data.exceptionDate);

  // Audit inside cancel_timetable_occurrence_with_notifications: TIMETABLE_OCCURRENCE_CANCELLED
  const result = await invokeAtomicTimetableRpc("cancel_timetable_occurrence_with_notifications", {
    p_entry_id: entry.id,
    p_exception_date: parsed.data.exceptionDate,
    p_reason: parsed.data.reason,
    p_expected_version: parsed.data.expectedVersion ?? null,
  });
  return {
    exception: exceptionFromAtomic(result),
    context: contextFromAtomicResult({
      eventType: "TIMETABLE_CANCELLED",
      assignment,
      result,
      affectedDate: parsed.data.exceptionDate,
    }),
  };
}

export async function rescheduleTimetableOccurrence(input: unknown) {
  requireConfigured();
  const session = await requireTimetableManager();
  const parsed = timetableRescheduleSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const { entry, assignment } = await loadParentForException(
    parsed.data.timetableEntryId,
    session.user.institution_id,
  );
  assertExceptionDateMatchesWeekly(entry, parsed.data.exceptionDate);
  await assertNoRescheduleConflicts({
    parent: {
      id: entry.id,
      facultyAssignmentId: entry.faculty_assignment_id,
      facultyProfileId: assignment.faculty_profile_id,
      sectionId: assignment.section_id,
      scheduleType: "WEEKLY",
      dayOfWeek: entry.day_of_week,
      specificDate: null,
      effectiveFrom: entry.effective_from,
      effectiveTo: entry.effective_to,
      startTime: entry.start_time,
      endTime: entry.end_time,
      room: entry.room,
      status: "PUBLISHED",
    },
    date: parsed.data.exceptionDate,
    startTime: parsed.data.newStartTime,
    endTime: parsed.data.newEndTime,
    room: parsed.data.newRoom,
    institutionId: session.user.institution_id,
  });

  // Audit inside reschedule_timetable_occurrence_with_notifications: TIMETABLE_OCCURRENCE_RESCHEDULED
  const result = await invokeAtomicTimetableRpc("reschedule_timetable_occurrence_with_notifications", {
    p_entry_id: entry.id,
    p_exception_date: parsed.data.exceptionDate,
    p_new_start: parsed.data.newStartTime,
    p_new_end: parsed.data.newEndTime,
    p_new_room: parsed.data.newRoom,
    p_reason: parsed.data.reason,
    p_expected_version: parsed.data.expectedVersion ?? null,
  });
  return {
    exception: exceptionFromAtomic(result),
    context: contextFromAtomicResult({
      eventType: "TIMETABLE_RESCHEDULED",
      assignment,
      result,
      affectedDate: parsed.data.exceptionDate,
    }),
  };
}
