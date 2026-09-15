import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { timetableCtaPath } from "@/lib/notifications/cta";
import { mapAtomicTimetableError, type AtomicTimetableResult } from "@/lib/timetable/atomic";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { FacultyAssignment } from "@/types/academic-mapping";
import type { TimetableChangeContext, TimetableChangeEvent, TimetableEntry, TimetableException } from "@/types/timetable";

function throwMapped(error: { message?: string } | null) {
  const message = error?.message ?? "";
  const code = mapAtomicTimetableError(message);
  if (code === "CONFLICT") {
    throw new AppError("CONFLICT", "The timetable was changed by another user. Refresh and try again.");
  }
  if (code === "FORBIDDEN") {
    throw new AppError("FORBIDDEN", "You cannot change this timetable.");
  }
  if (code === "VALIDATION_ERROR") {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function parseResult(data: unknown): AtomicTimetableResult {
  const row = (data ?? {}) as AtomicTimetableResult;
  if (!row.eventId || !row.entry) {
    throw new AppError("INTERNAL_ERROR");
  }
  return row;
}

export async function invokeAtomicTimetableRpc(
  name:
    | "publish_timetable_with_notifications"
    | "update_published_timetable_with_notifications"
    | "archive_published_timetable_with_notifications"
    | "cancel_timetable_occurrence_with_notifications"
    | "reschedule_timetable_occurrence_with_notifications",
  args: Record<string, unknown>,
) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    throwMapped(error);
  }
  return parseResult(data);
}

export function contextFromAtomicResult(input: {
  eventType: TimetableChangeEvent;
  assignment: FacultyAssignment;
  result: AtomicTimetableResult;
  affectedDate?: string | null;
}): TimetableChangeContext {
  const entry = input.result.entry;
  const week =
    input.affectedDate ??
    (typeof entry.specific_date === "string" ? entry.specific_date : null) ??
    (typeof entry.effective_from === "string" ? entry.effective_from : null);
  return {
    eventType: input.eventType,
    timetableEntryId: String(entry.id),
    notified: true,
    affectedRecipientCount: input.result.recipientCount,
    assignmentIds: [input.assignment.id],
    programmeId: input.assignment.programme_id,
    batchId: input.assignment.batch_id,
    semesterId: input.assignment.semester_id,
    sectionId: input.assignment.section_id,
    subjectId: input.assignment.subject_id,
    affectedDate: input.affectedDate ?? null,
    ctaPath: timetableCtaPath("STUDENT", week),
    note: "Timetable write, audit, in-app notifications, and optional email queue committed together. Email send is later.",
  };
}

export function entryFromAtomic(result: AtomicTimetableResult) {
  return result.entry as unknown as TimetableEntry;
}

export function exceptionFromAtomic(result: AtomicTimetableResult) {
  return result.exception as unknown as TimetableException;
}
