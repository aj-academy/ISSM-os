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
import { writeAuditLog } from "@/server/audit/write-audit";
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
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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
  const assignments: WeeklyDraftAssignment[] = [];

  for (const change of changes) {
    const assignment = await loadAssignableFacultyAssignment(change.facultyAssignmentId, institutionId);
    await assertAssignmentManageable(assignment);
    await assertAssignmentReadyForTimetable(assignment, institutionId);
    if (assignment.section_id !== sectionId) {
      throw new AppError("VALIDATION_ERROR", "Every period must belong to the selected section.");
    }
    assignments.push({
      id: assignment.id,
      sectionId: assignment.section_id,
      facultyProfileId: assignment.faculty_profile_id,
      subjectId: assignment.subject_id,
      status: assignment.status,
    });
  }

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
    if (message.includes("TIMETABLE_SLOT_CONFLICT") || message.includes("TIMETABLE_CONFLICT")) {
      throw new AppError("CONFLICT", "A period conflict was found. Nothing was saved.");
    }
    if (message.includes("TIMETABLE_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "You cannot change the timetable.");
    }
    if (isMissingDraftBatchRpcError(error)) {
      // Atomic single multi-row RLS insert when save_timetable_draft_batch RPC is not yet deployed.
      const session = await requireTimetableManager();
      const rows = batch.changes.map((change) => ({
        institution_id: session.user.institution_id,
        faculty_assignment_id: change.facultyAssignmentId,
        schedule_type: "WEEKLY" as const,
        day_of_week: change.dayOfWeek,
        specific_date: null,
        effective_from: change.effectiveFrom,
        effective_to: null,
        start_time: change.startTime,
        end_time: change.endTime,
        room: null,
        notes: null,
        status: "DRAFT" as const,
        version: 1,
        created_by: session.user.id,
        updated_by: session.user.id,
      }));
      const { data: inserted, error: insertError } = await supabase
        .from("timetable_entries")
        .insert(rows)
        .select("id, faculty_assignment_id");
      if (insertError) {
        logger.error("Timetable draft batch fallback insert failed", { code: insertError.code });
        if (insertError.code === "42501") {
          throw new AppError("FORBIDDEN", "You cannot change the timetable.");
        }
        throw new AppError(
          "VALIDATION_ERROR",
          "The timetable draft could not be saved. No periods were saved.",
        );
      }
      logger.warn("save_timetable_draft_batch RPC missing; saved draft batch via atomic RLS insert", {
        count: inserted?.length ?? 0,
      });
      const role = session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR";
      for (const row of inserted ?? []) {
        await writeAuditLog({
          institutionId: session.user.institution_id,
          actorUserId: session.user.id,
          actorRole: role,
          action: "TIMETABLE_CREATED",
          entityType: "TIMETABLE_ENTRY",
          entityId: String(row.id),
          after: {
            status: "DRAFT",
            faculty_assignment_id: String(row.faculty_assignment_id),
          },
        });
      }
      return { saved: true as const, issues: [] as WeeklyDraftIssue[] };
    }
    throw new AppError("VALIDATION_ERROR", "The timetable draft could not be saved. No periods were saved.");
  }
  return { saved: true as const, issues: [] as WeeklyDraftIssue[] };
}
