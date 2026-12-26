import "server-only";

import { z } from "zod";
import { assertAssignmentHierarchy } from "@/lib/academic/hierarchy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  assertCoordinatorAcademicScope,
} from "@/server/authz/academic-access";
import { requireTimetableManager } from "@/server/authz/timetable-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { assertFacultySelectableForMapping } from "@/server/services/academic-mapping/faculty-selector";
import { loadPlacementRefs } from "@/server/services/academic-mapping/refs";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { saveTimetableDraftBatch } from "@/server/services/timetable/draft-batch";
import { hasAnyRole, isGlobalSuperAdminRole } from "@/types/roles";
import type { IsoWeekday } from "@/types/timetable";

const uuidField = z.string().uuid("Select a valid record.");
const timeField = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Invalid time format.");
const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format.");

const integratedSlotSchema = z
  .object({
    sectionId: uuidField,
    subjectId: uuidField,
    facultyProfileId: uuidField,
    dayOfWeek: z.number().int().min(1).max(7),
    slotDate: dateField,
    startTime: timeField,
    endTime: timeField,
    effectiveFrom: dateField,
    effectiveTo: dateField.optional().nullable(),
    createAssignmentIfMissing: z.boolean().default(false),
    changeReason: z
      .string()
      .optional()
      .nullable()
      .transform((value) => {
        const next = value?.trim() ?? "";
        return next.length === 0 ? null : next;
      }),
  })
  .superRefine((val, ctx) => {
    if (val.endTime.slice(0, 5) <= val.startTime.slice(0, 5)) {
      ctx.addIssue({
        code: "custom",
        path: ["endTime"],
        message: "End time must be after start time.",
      });
    }
    if (val.effectiveTo && val.effectiveTo < val.effectiveFrom) {
      ctx.addIssue({
        code: "custom",
        path: ["effectiveTo"],
        message: "Effective end date cannot be before start date.",
      });
    }
    if (val.slotDate < val.effectiveFrom) {
      ctx.addIssue({
        code: "custom",
        path: ["effectiveFrom"],
        message: "Assignment start date must be on or before the scheduled class date.",
      });
    }
    if (val.effectiveTo && val.slotDate > val.effectiveTo) {
      ctx.addIssue({
        code: "custom",
        path: ["effectiveTo"],
        message: "Scheduled class date must be within the assignment effective dates.",
      });
    }
  });

export function isMissingIntegratedTimetableRpcError(error: {
  code?: string | null;
  message?: string | null;
}) {
  const code = String(error.code ?? "").trim();
  const message = String(error.message ?? "");
  if (code === "PGRST202") {
    return message === "" || /save_timetable_slot_with_faculty_assignment/i.test(message);
  }
  if (code === "42883") {
    return /save_timetable_slot_with_faculty_assignment/i.test(message);
  }
  return /could not find the function\s+public\.save_timetable_slot_with_faculty_assignment\b/i.test(
    message,
  );
}

/**
 * Reuses an existing active faculty assignment or, when explicitly confirmed by an authorized
 * Admin, atomically creates the canonical faculty_assignments row + timetable period together.
 * Fails closed when the atomic RPC is unavailable rather than leaving a partial assignment.
 */
export async function saveTimetableSlotWithAssignment(input: unknown) {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const session = await requireTimetableManager();
  const parsed = integratedSlotSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? "Please check the timetable slot details.";
    throw new AppError("VALIDATION_ERROR", first);
  }

  const institutionId = resolveInstitutionId(session.user.institution_id);
  const actorCampusId = await resolveActorCampusIdForSession(session);
  const supabase = await createAuthenticatedServerClient();

  const { data: sectionRow, error: sectionError } = await supabase
    .from("sections")
    .select("id, institution_id, batch_id, semester_id, campus_id, batches(programme_id)")
    .eq("id", parsed.data.sectionId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (sectionError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!sectionRow) {
    throw new AppError("NOT_FOUND", "Selected section was not found.");
  }
  if (!isGlobalSuperAdminRole(session.roles) && sectionRow.campus_id !== actorCampusId) {
    throw new AppError("FORBIDDEN", "That section belongs to another campus.");
  }

  const batchMeta = sectionRow.batches as unknown as { programme_id?: string } | null;
  const programmeId = String(batchMeta?.programme_id ?? "");
  const batchId = String(sectionRow.batch_id ?? "");
  const semesterId = String(sectionRow.semester_id ?? "");
  if (!programmeId || !batchId || !semesterId) {
    throw new AppError("VALIDATION_ERROR", "Section academic hierarchy is incomplete.");
  }

  if (!hasAnyRole(session.roles, ["SUPER_ADMIN"])) {
    await assertCoordinatorAcademicScope({
      programmeId,
      batchId,
      semesterId,
      sectionId: parsed.data.sectionId,
    });
  }

  await assertFacultySelectableForMapping(parsed.data.facultyProfileId, actorCampusId);
  const refs = await loadPlacementRefs({
    programmeId,
    batchId,
    semesterId,
    sectionId: parsed.data.sectionId,
    subjectId: parsed.data.subjectId,
  });
  assertAssignmentHierarchy(institutionId, refs);

  const { data: existingAssignment, error: existingError } = await supabase
    .from("faculty_assignments")
    .select("id, status, effective_from, effective_to")
    .eq("institution_id", institutionId)
    .eq("faculty_profile_id", parsed.data.facultyProfileId)
    .eq("subject_id", parsed.data.subjectId)
    .eq("programme_id", programmeId)
    .eq("batch_id", batchId)
    .eq("semester_id", semesterId)
    .eq("section_id", parsed.data.sectionId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (existingError) {
    throw new AppError("INTERNAL_ERROR");
  }

  if (existingAssignment) {
    if (
      parsed.data.slotDate < String(existingAssignment.effective_from) ||
      (existingAssignment.effective_to &&
        parsed.data.slotDate > String(existingAssignment.effective_to))
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "The scheduled date falls outside the existing teaching assignment's effective dates.",
      );
    }
    const batchResult = await saveTimetableDraftBatch({
      sectionId: parsed.data.sectionId,
      changes: [
        {
          clientKey: `int-${parsed.data.dayOfWeek}-${parsed.data.startTime.slice(0, 5)}`.slice(0, 40),
          facultyAssignmentId: existingAssignment.id,
          dayOfWeek: parsed.data.dayOfWeek as IsoWeekday,
          effectiveFrom: parsed.data.slotDate,
          startTime: parsed.data.startTime,
          endTime: parsed.data.endTime,
        },
      ],
    });
    if (!batchResult.saved) {
      const msg = batchResult.issues.map((issue) => issue.message).join(" ").trim();
      throw new AppError("CONFLICT", msg || "A period conflict was found. Nothing was saved.");
    }
    return {
      saved: true as const,
      reusedAssignment: true,
      assignmentId: String(existingAssignment.id),
    };
  }

  if (!parsed.data.createAssignmentIfMissing) {
    throw new AppError(
      "VALIDATION_ERROR",
      "No active teaching assignment exists for this subject and faculty. Confirm creating the teaching assignment together with this timetable period, or assign faculty first.",
    );
  }

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "save_timetable_slot_with_faculty_assignment",
    {
      p_section_id: parsed.data.sectionId,
      p_subject_id: parsed.data.subjectId,
      p_faculty_profile_id: parsed.data.facultyProfileId,
      p_day_of_week: parsed.data.dayOfWeek,
      p_slot_date: parsed.data.slotDate,
      p_start_time: parsed.data.startTime,
      p_end_time: parsed.data.endTime,
      p_effective_from: parsed.data.effectiveFrom,
      p_effective_to: parsed.data.effectiveTo ?? null,
      p_create_assignment: true,
      p_change_reason: parsed.data.changeReason ?? "Integrated timetable allocation",
    },
  );

  if (rpcError) {
    const message = String(rpcError.message ?? "");
    if (isMissingIntegratedTimetableRpcError(rpcError)) {
      logger.error("save_timetable_slot_with_faculty_assignment RPC missing; failing closed");
      throw new AppError(
        "VALIDATION_ERROR",
        "Atomic assignment and timetable save requires the save_timetable_slot_with_faculty_assignment database function. No partial assignment was created; use 'Create Teaching Assignment First' below.",
        { fieldErrors: { missingAtomicRpc: "true" } },
      );
    }
    if (
      rpcError.code === "23P01" ||
      rpcError.code === "23505" ||
      message.includes("TIMETABLE_PUBLISHED_PROTECTED") ||
      message.includes("TIMETABLE_SLOT_CONFLICT") ||
      message.includes("TIMETABLE_CONFLICT")
    ) {
      throw new AppError(
        "CONFLICT",
        "A faculty or section timetable conflict was found. Neither the teaching assignment nor the timetable period was saved.",
      );
    }
    if (
      rpcError.code === "42501" ||
      message.includes("TIMETABLE_FORBIDDEN") ||
      message.includes("FORBIDDEN") ||
      message.includes("CAMPUS_")
    ) {
      throw new AppError("FORBIDDEN", "You are not authorized to save this timetable assignment.");
    }
    logger.error("Integrated timetable slot save failed", { code: rpcError.code });
    throw new AppError(
      "VALIDATION_ERROR",
      "The integrated teaching assignment and timetable period could not be saved. Nothing was saved.",
    );
  }

  const resultPayload = (rpcData ?? {}) as {
    assignmentId?: string;
    assignment_id?: string;
    reusedAssignment?: boolean;
    reused_assignment?: boolean;
  };
  const assignmentId = resultPayload.assignmentId ?? resultPayload.assignment_id;
  const reusedAssignment = Boolean(
    resultPayload.reusedAssignment ?? resultPayload.reused_assignment,
  );
  return {
    saved: true as const,
    reusedAssignment,
    assignmentId: assignmentId ? String(assignmentId) : undefined,
  };
}
