import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  validateWeeklyDraftBatch,
  type WeeklyDraftAssignment,
  type WeeklyDraftChange,
  type WeeklyDraftExisting,
  type WeeklyDraftIssue,
} from "@/lib/timetable/weekly-draft";
import { weeklyDraftBatchSchema } from "@/lib/validation/timetable";
import { assertAssignmentManageable, requireTimetableManager } from "@/server/authz/timetable-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  assertAssignmentReadyForTimetable,
  loadAssignableFacultyAssignment,
} from "@/server/services/timetable/assignment-guard";
import type { FacultyAssignment } from "@/types/academic-mapping";
import type { IsoWeekday } from "@/types/timetable";

const ENTRY_CHUNK = 100;

export function isMissingDraftBatchRpcError(error: {
  code?: string | null;
  message?: string | null;
}) {
  const code = String(error.code ?? "").trim();
  const message = String(error.message ?? "");
  if (code === "PGRST202") {
    return message === "" || /save_timetable_draft_batch/i.test(message);
  }
  if (code === "42883") {
    return /save_timetable_draft_batch/i.test(message);
  }
  return /could not find the function\s+public\.save_timetable_draft_batch\b/i.test(message);
}

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function parseBatch(input: unknown) {
  const parsed = weeklyDraftBatchSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Check the unsaved timetable periods.");
  }
  return parsed.data;
}

async function loadBatchContext(sectionId: string, changes: WeeklyDraftChange[]) {
  const session = await requireTimetableManager();
  const institutionId = session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const uniqueAssignmentIds = [...new Set(changes.map((change) => change.facultyAssignmentId))];
  const loadedAssignments = await Promise.all(
    uniqueAssignmentIds.map(async (facultyAssignmentId) => {
      const assignment = await loadAssignableFacultyAssignment(facultyAssignmentId, institutionId);
      await assertAssignmentManageable(assignment);
      await assertAssignmentReadyForTimetable(assignment, institutionId);
      if (assignment.section_id !== sectionId) {
        throw new AppError("VALIDATION_ERROR", "Every period must belong to the selected section.");
      }
      return {
        id: assignment.id,
        sectionId: assignment.section_id,
        facultyProfileId: assignment.faculty_profile_id,
        subjectId: assignment.subject_id,
        status: assignment.status,
      } satisfies WeeklyDraftAssignment;
    }),
  );
  const assignments: WeeklyDraftAssignment[] = loadedAssignments;

  const facultyIds = [...new Set(assignments.map((row) => row.facultyProfileId))];
  const { data: sectionAssignments, error: sectionError } = await supabase
    .from("faculty_assignments")
    .select("id, faculty_profile_id, section_id, subject_id, status")
    .eq("institution_id", institutionId)
    .eq("section_id", sectionId)
    .eq("status", "ACTIVE")
    .limit(200);
  if (sectionError) throw new AppError("INTERNAL_ERROR");

  const { data: facultyAssignments, error: facultyError } = await supabase
    .from("faculty_assignments")
    .select("id, faculty_profile_id, section_id, subject_id, status")
    .eq("institution_id", institutionId)
    .in("faculty_profile_id", facultyIds)
    .eq("status", "ACTIVE")
    .limit(200);
  if (facultyError) throw new AppError("INTERNAL_ERROR");

  const known = new Map<string, FacultyAssignment>();
  for (const row of [...(sectionAssignments ?? []), ...(facultyAssignments ?? [])]) {
    known.set(String(row.id), row as FacultyAssignment);
  }
  for (const row of assignments) {
    if (!known.has(row.id)) {
      known.set(row.id, {
        id: row.id,
        faculty_profile_id: row.facultyProfileId,
        section_id: row.sectionId,
        subject_id: row.subjectId,
        status: row.status,
      } as FacultyAssignment);
    }
  }

  const ids = [...known.keys()];
  const existing: WeeklyDraftExisting[] = [];
  for (let index = 0; index < ids.length; index += ENTRY_CHUNK) {
    const chunk = ids.slice(index, index + ENTRY_CHUNK);
    const { data, error } = await supabase
      .from("timetable_entries")
      .select(
        "id, faculty_assignment_id, schedule_type, day_of_week, specific_date, effective_from, effective_to, start_time, end_time, status",
      )
      .eq("institution_id", institutionId)
      .in("faculty_assignment_id", chunk)
      .in("status", ["DRAFT", "PUBLISHED"])
      .limit(200);
    if (error) throw new AppError("INTERNAL_ERROR");
    for (const row of data ?? []) {
      const assignment = known.get(String(row.faculty_assignment_id));
      if (!assignment) continue;
      existing.push({
        id: String(row.id),
        facultyAssignmentId: String(row.faculty_assignment_id),
        facultyProfileId: assignment.faculty_profile_id,
        sectionId: assignment.section_id,
        scheduleType: row.schedule_type,
        dayOfWeek: row.day_of_week,
        specificDate: row.specific_date,
        effectiveFrom: row.effective_from,
        effectiveTo: row.effective_to,
        startTime: String(row.start_time),
        endTime: String(row.end_time),
        status: row.status,
      });
    }
  }

  return { institutionId, assignments, existing };
}

export async function validateTimetableDraftBatch(input: unknown): Promise<WeeklyDraftIssue[]> {
  requireConfigured();
  const batch = parseBatch(input);
  const changes = batch.changes.map((change) => ({
    ...change,
    dayOfWeek: change.dayOfWeek as IsoWeekday,
  }));
  const context = await loadBatchContext(batch.sectionId, changes);
  return validateWeeklyDraftBatch({
    canManage: true,
    sectionId: batch.sectionId,
    changes,
    assignments: context.assignments,
    existing: context.existing,
  });
}

export async function saveTimetableDraftBatch(input: unknown) {
  requireConfigured();
  const issues = await validateTimetableDraftBatch(input);
  if (issues.length > 0) {
    return { saved: false as const, issues };
  }
  const batch = parseBatch(input);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("save_timetable_draft_batch", {
    p_section_id: batch.sectionId,
    p_changes: batch.changes,
  });
  if (error) {
    const message = error.message ?? "";
    if (message.includes("TIMETABLE_PUBLISHED_PROTECTED")) {
      throw new AppError(
        "CONFLICT",
        "A published class already occupies one of these periods. Nothing was saved.",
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
    if (isMissingDraftBatchRpcError(error)) {
      logger.error("save_timetable_draft_batch RPC missing; refusing unprotected fallback");
      throw new AppError(
        "VALIDATION_ERROR",
        "Timetable concurrency protection (save_timetable_draft_batch) is not installed on this database yet. No periods were saved.",
      );
    }
    throw new AppError("VALIDATION_ERROR", "The timetable draft could not be saved. No periods were saved.");
  }
  return { saved: true as const, issues: [] as WeeklyDraftIssue[] };
}
