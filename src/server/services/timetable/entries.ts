import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { scheduleWithinAssignmentPeriod } from "@/lib/timetable/conflicts";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  timetableArchiveSchema,
  timetableEntryInputSchema,
  timetablePublishSchema,
  timetableUpdateSchema,
  zodFieldErrors,
} from "@/lib/validation/timetable";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertAssignmentManageable, loadTimetableEntry, requireTimetableManager } from "@/server/authz/timetable-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { assertAssignmentReadyForTimetable, loadAssignableFacultyAssignment } from "@/server/services/timetable/assignment-guard";
import { assertNoPublishConflicts } from "@/server/services/timetable/conflict-load";
import { loadTimetableClassLabels } from "@/server/services/timetable/labels";
import { unpublishedTimetableContext } from "@/server/services/notifications/timetable";
import { contextFromAtomicResult, entryFromAtomic, invokeAtomicTimetableRpc } from "@/server/services/timetable/atomic";
import { previewPublishImpact } from "@/server/services/timetable/recipients";
import type { FacultyAssignment } from "@/types/academic-mapping";
import type { IsoWeekday, TimetableEntry, TimetableListQuery } from "@/types/timetable";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function assertTimetableDbWriteError(
  error: { code?: string | null; message?: string | null },
  operation: string,
): never {
  logger.error(operation, { code: error.code });
  const message = error.message ?? "";
  if (message.includes("TIMETABLE_PUBLISHED_PROTECTED")) {
    throw new AppError(
      "CONFLICT",
      "A published class already occupies this period. Nothing was saved.",
    );
  }
  if (
    error.code === "23P01" ||
    message.includes("TIMETABLE_SLOT_CONFLICT") ||
    message.includes("TIMETABLE_CONFLICT")
  ) {
    throw new AppError("CONFLICT", "A period conflict was found. Nothing was saved.");
  }
  if (error.code === "42501" || message.includes("TIMETABLE_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You cannot change the timetable.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function actorRole(roles: string[]): "SUPER_ADMIN" | "FACULTY_COORDINATOR" {
  return roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR";
}

function toConflictCandidate(entry: {
  id?: string;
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
}, assignment: FacultyAssignment) {
  return {
    id: entry.id ?? "new",
    facultyAssignmentId: entry.faculty_assignment_id,
    facultyProfileId: assignment.faculty_profile_id,
    sectionId: assignment.section_id,
    scheduleType: entry.schedule_type,
    dayOfWeek: entry.day_of_week as IsoWeekday | null,
    specificDate: entry.specific_date,
    effectiveFrom: entry.effective_from,
    effectiveTo: entry.effective_to,
    startTime: entry.start_time,
    endTime: entry.end_time,
    room: entry.room,
    status: entry.status,
  };
}

function schedulePayload(data: {
  facultyAssignmentId: string;
  scheduleType: "WEEKLY" | "ONE_OFF";
  dayOfWeek?: number | null;
  specificDate?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  startTime: string;
  endTime: string;
  room: string | null;
  notes: string | null;
}) {
  return {
    faculty_assignment_id: data.facultyAssignmentId,
    schedule_type: data.scheduleType,
    day_of_week: data.scheduleType === "WEEKLY" ? data.dayOfWeek : null,
    specific_date: data.scheduleType === "ONE_OFF" ? data.specificDate : null,
    effective_from: data.scheduleType === "WEEKLY" ? data.effectiveFrom : data.specificDate,
    effective_to: data.scheduleType === "WEEKLY" ? data.effectiveTo : null,
    start_time: data.startTime,
    end_time: data.endTime,
    room: data.room,
    notes: data.notes,
  };
}

async function authorizeAssignmentWrite(assignmentId: string, institutionId: string) {
  const assignment = await loadAssignableFacultyAssignment(assignmentId, institutionId);
  await assertAssignmentManageable(assignment);
  await assertAssignmentReadyForTimetable(assignment, institutionId);
  return assignment;
}

function assertScheduleFitsAssignment(
  payload: ReturnType<typeof schedulePayload>,
  assignment: FacultyAssignment,
) {
  const ok = scheduleWithinAssignmentPeriod(
    {
      scheduleType: payload.schedule_type,
      specificDate: payload.specific_date,
      effectiveFrom: payload.effective_from,
      effectiveTo: payload.effective_to,
    },
    { effectiveFrom: assignment.effective_from, effectiveTo: assignment.effective_to },
  );
  if (!ok) {
    throw new AppError("VALIDATION_ERROR", "Timetable dates must stay inside the faculty assignment period.");
  }
}

export async function listTimetableEntries(query: TimetableListQuery) {
  requireConfigured();
  const session = await requireTimetableManager();
  const supabase = await createAuthenticatedServerClient();
  const from = (query.page - 1) * query.pageSize;
  const scoped = Boolean(
    query.programmeId ||
      query.batchId ||
      query.semesterId ||
      query.sectionId ||
      query.subjectId ||
      query.facultyProfileId,
  );
  const assignmentSelect = scoped
    ? "faculty_assignments!inner(faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id)"
    : "faculty_assignments(faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id)";
  let request = supabase
    .from("timetable_entries")
    .select(`*, ${assignmentSelect}`, { count: "exact" })
    .eq("institution_id", session.user.institution_id)
    .order("updated_at", { ascending: false });

  if (query.programmeId) request = request.eq("faculty_assignments.programme_id", query.programmeId);
  if (query.batchId) request = request.eq("faculty_assignments.batch_id", query.batchId);
  if (query.semesterId) request = request.eq("faculty_assignments.semester_id", query.semesterId);
  if (query.sectionId) request = request.eq("faculty_assignments.section_id", query.sectionId);
  if (query.subjectId) request = request.eq("faculty_assignments.subject_id", query.subjectId);
  if (query.facultyProfileId) {
    request = request.eq("faculty_assignments.faculty_profile_id", query.facultyProfileId);
  }
  if (query.status && query.status !== "ALL") request = request.eq("status", query.status);
  if (query.scheduleType && query.scheduleType !== "ALL") request = request.eq("schedule_type", query.scheduleType);
  request = request.range(from, from + query.pageSize - 1);

  const { data, error, count } = await request;
  if (error) {
    logger.error("Timetable list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  let items = data ?? [];
  if (query.programmeId || query.batchId || query.semesterId || query.sectionId || query.subjectId || query.facultyProfileId) {
    items = items.filter((row) => {
      const assignment = row.faculty_assignments as {
        faculty_profile_id?: string;
        subject_id?: string;
        programme_id?: string;
        batch_id?: string;
        semester_id?: string;
        section_id?: string;
      } | null;
      if (!assignment) return false;
      if (query.programmeId && assignment.programme_id !== query.programmeId) return false;
      if (query.batchId && assignment.batch_id !== query.batchId) return false;
      if (query.semesterId && assignment.semester_id !== query.semesterId) return false;
      if (query.sectionId && assignment.section_id !== query.sectionId) return false;
      if (query.subjectId && assignment.subject_id !== query.subjectId) return false;
      if (query.facultyProfileId && assignment.faculty_profile_id !== query.facultyProfileId) return false;
      return true;
    });
  }

  const labels = await loadTimetableClassLabels(items.map((row) => String(row.id)));
  return {
    items: items.map((row) => ({
      ...(row as TimetableEntry),
      label: labels.get(String(row.id)),
    })),
    total: count ?? items.length,
  };
}

export async function createTimetableDraft(input: unknown, requestedInstitutionId?: string) {
  requireConfigured();
  const session = await requireTimetableManager();
  const parsed = timetableEntryInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const assignment = await authorizeAssignmentWrite(parsed.data.facultyAssignmentId, institutionId);
  const payload = schedulePayload(parsed.data);
  assertScheduleFitsAssignment(payload, assignment);

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("timetable_entries")
    .insert({
      institution_id: institutionId,
      ...payload,
      status: "DRAFT",
      version: 1,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    assertTimetableDbWriteError(error, "Timetable create failed");
  }
  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: actorRole(session.roles),
    action: "TIMETABLE_CREATED",
    entityType: "TIMETABLE_ENTRY",
    entityId: data.id,
    after: { status: "DRAFT", faculty_assignment_id: payload.faculty_assignment_id },
  });
  return {
    entry: data as TimetableEntry,
    context: unpublishedTimetableContext({
      eventType: "TIMETABLE_CREATED",
      timetableEntryId: data.id,
      assignment,
    }),
  };
}

export async function updateTimetableEntry(input: unknown, requestedInstitutionId?: string) {
  requireConfigured();
  const session = await requireTimetableManager();
  const parsed = timetableUpdateSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const before = await loadTimetableEntry(parsed.data.id);
  const assignment = await authorizeAssignmentWrite(parsed.data.facultyAssignmentId, institutionId);
  const previousAssignment =
    before.faculty_assignment_id === assignment.id
      ? assignment
      : await loadAssignableFacultyAssignment(before.faculty_assignment_id, institutionId);
  if (before.faculty_assignment_id !== assignment.id) {
    await assertAssignmentManageable(previousAssignment);
  }
  const payload = schedulePayload(parsed.data);
  assertScheduleFitsAssignment(payload, assignment);

  if (before.status === "PUBLISHED") {
    await assertNoPublishConflicts(
      toConflictCandidate(
        {
          id: before.id,
          faculty_assignment_id: payload.faculty_assignment_id,
          schedule_type: payload.schedule_type,
          day_of_week: payload.day_of_week ?? null,
          specific_date: payload.specific_date ?? null,
          effective_from: payload.effective_from ?? null,
          effective_to: payload.effective_to ?? null,
          start_time: payload.start_time,
          end_time: payload.end_time,
          room: payload.room,
          status: "PUBLISHED",
        },
        assignment,
      ),
      institutionId,
    );
  }

  if (before.status === "PUBLISHED") {
    const result = await invokeAtomicTimetableRpc("update_published_timetable_with_notifications", {
      p_entry_id: parsed.data.id,
      p_expected_version: parsed.data.expectedVersion,
      p_faculty_assignment_id: payload.faculty_assignment_id,
      p_schedule_type: payload.schedule_type,
      p_day_of_week: payload.day_of_week,
      p_specific_date: payload.specific_date,
      p_effective_from: payload.effective_from,
      p_effective_to: payload.effective_to,
      p_start_time: payload.start_time,
      p_end_time: payload.end_time,
      p_room: payload.room,
      p_notes: payload.notes,
    });
    return {
      entry: entryFromAtomic(result),
      context: contextFromAtomicResult({
        eventType: "TIMETABLE_UPDATED",
        assignment,
        result,
      }),
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("timetable_entries")
    .update({
      ...payload,
      version: before.version + 1,
      updated_by: session.user.id,
    })
    .eq("id", parsed.data.id)
    .eq("version", parsed.data.expectedVersion)
    .eq("institution_id", institutionId)
    .select("*")
    .maybeSingle();
  if (error) {
    assertTimetableDbWriteError(error, "Timetable update failed");
  }
  if (!data) {
    throw new AppError("CONFLICT", "The timetable was changed by another user. Refresh and try again.");
  }
  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: actorRole(session.roles),
    action: "TIMETABLE_UPDATED",
    entityType: "TIMETABLE_ENTRY",
    entityId: parsed.data.id,
    before: {
      start_time: before.start_time,
      end_time: before.end_time,
      room: before.room,
      status: before.status,
      version: before.version,
    },
    after: {
      start_time: data.start_time,
      end_time: data.end_time,
      room: data.room,
      status: data.status,
      version: data.version,
    },
  });
  return {
    entry: data as TimetableEntry,
    context: unpublishedTimetableContext({
      eventType: "TIMETABLE_UPDATED",
      timetableEntryId: data.id,
      assignment,
    }),
  };
}

export async function publishTimetableEntry(input: unknown) {
  requireConfigured();
  const session = await requireTimetableManager();
  const parsed = timetablePublishSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const before = await loadTimetableEntry(parsed.data.id);
  const assignment = await authorizeAssignmentWrite(before.faculty_assignment_id, session.user.institution_id);
  await assertNoPublishConflicts(toConflictCandidate({ ...before, status: "PUBLISHED" }, assignment), session.user.institution_id);

  // Audit inside publish_timetable_with_notifications: TIMETABLE_PUBLISHED
  const result = await invokeAtomicTimetableRpc("publish_timetable_with_notifications", {
    p_entry_id: parsed.data.id,
    p_expected_version: parsed.data.expectedVersion,
  });
  const preview = await previewPublishImpact(assignment);
  return {
    entry: entryFromAtomic(result),
    context: contextFromAtomicResult({
      eventType: "TIMETABLE_CREATED",
      assignment,
      result,
    }),
    preview,
  };
}

export async function archiveTimetableEntry(input: unknown) {
  requireConfigured();
  const session = await requireTimetableManager();
  const parsed = timetableArchiveSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const before = await loadTimetableEntry(parsed.data.id);
  const assignment = await loadAssignableFacultyAssignment(before.faculty_assignment_id, session.user.institution_id);
  await assertAssignmentManageable(assignment);

  if (before.status === "PUBLISHED") {
    const result = await invokeAtomicTimetableRpc("archive_published_timetable_with_notifications", {
      p_entry_id: parsed.data.id,
      p_expected_version: parsed.data.expectedVersion,
    });
    return {
      entry: entryFromAtomic(result),
      context: contextFromAtomicResult({
        eventType: "TIMETABLE_UPDATED",
        assignment,
        result,
      }),
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("timetable_entries")
    .update({
      status: "ARCHIVED",
      version: before.version + 1,
      updated_by: session.user.id,
    })
    .eq("id", parsed.data.id)
    .eq("version", parsed.data.expectedVersion)
    .select("*")
    .maybeSingle();
  if (error) {
    assertTimetableDbWriteError(error, "Timetable update failed");
  }
  if (!data) {
    throw new AppError("CONFLICT", "The timetable was changed by another user. Refresh and try again.");
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: actorRole(session.roles),
    action: "TIMETABLE_ARCHIVED",
    entityType: "TIMETABLE_ENTRY",
    entityId: data.id,
    before: { status: before.status },
    after: { status: "ARCHIVED" },
  });
  return {
    entry: data as TimetableEntry,
    context: unpublishedTimetableContext({
      eventType: "TIMETABLE_ARCHIVED",
      timetableEntryId: data.id,
      assignment,
    }),
  };
}

export async function getPublishPreview(id: string) {
  requireConfigured();
  const session = await requireTimetableManager();
  const entry = await loadTimetableEntry(id);
  const assignment = await loadAssignableFacultyAssignment(entry.faculty_assignment_id, session.user.institution_id);
  await assertAssignmentManageable(assignment);
  const labels = await loadTimetableClassLabels([entry.id]);
  const preview = await previewPublishImpact(assignment);
  return {
    entry,
    label: labels.get(entry.id),
    preview,
  };
}

export async function countFuturePublishedForAssignment(assignmentId: string, assignmentEndDate: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("timetable_entries")
    .select("id, schedule_type, specific_date, effective_from, effective_to, status")
    .eq("faculty_assignment_id", assignmentId)
    .eq("status", "PUBLISHED");
  if (error) {
    assertTimetableDbWriteError(error, "Timetable update failed");
  }
  return (data ?? []).filter((row) => {
    if (row.schedule_type === "ONE_OFF") {
      return Boolean(row.specific_date && row.specific_date > assignmentEndDate);
    }
    if (row.effective_from && row.effective_from > assignmentEndDate) return true;
    return !row.effective_to || row.effective_to > assignmentEndDate;
  }).length;
}
