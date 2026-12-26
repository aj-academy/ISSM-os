import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  requestAttendanceCorrectionSchema,
  reviewAttendanceCorrectionSchema,
  zodFieldErrors,
} from "@/lib/validation/attendance";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  assertAttendanceSectionScope,
  requireAttendanceCorrectionReviewer,
  requireAttendanceMarker,
} from "@/server/authz/attendance-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { AcademicAttendanceCorrectionRequest } from "@/types/attendance";
import type { z } from "zod";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export async function requestAttendanceCorrection(
  input: z.infer<typeof requestAttendanceCorrectionSchema>,
) {
  requireConfigured();
  const parsed = requestAttendanceCorrectionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid correction request.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const actor = await requireAttendanceMarker();
  const supabase = await createAuthenticatedServerClient();

  const { data: entry, error: entryError } = await supabase
    .from("academic_attendance_entries")
    .select("*, academic_attendance_sessions!attendance_session_id!inner(id, status, mode, attendance_date, programme_id, batch_id, semester_id, section_id, faculty_assignment_id)")
    .eq("id", parsed.data.entryId)
    .maybeSingle();

  if (entryError) {
    logger.error("Correction entry load failed", { code: entryError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!entry) {
    throw new AppError("NOT_FOUND", "Attendance entry was not found.");
  }

  const attendanceSession = entry.academic_attendance_sessions as {
    status: string;
    mode?: string;
    attendance_date?: string;
    programme_id?: string;
    batch_id?: string;
    semester_id?: string;
    section_id?: string;
    faculty_assignment_id?: string | null;
    class_teacher_assignment_id?: string | null;
  };
  if (
    attendanceSession.programme_id &&
    attendanceSession.batch_id &&
    attendanceSession.semester_id &&
    attendanceSession.section_id &&
    attendanceSession.attendance_date
  ) {
    await assertAttendanceSectionScope({
      programmeId: attendanceSession.programme_id,
      batchId: attendanceSession.batch_id,
      semesterId: attendanceSession.semester_id,
      sectionId: attendanceSession.section_id,
      attendanceDate: attendanceSession.attendance_date,
      mode: attendanceSession.mode === "PERIOD_WISE" ? "PERIOD_WISE" : "TWICE_DAILY",
      facultyAssignmentId: attendanceSession.faculty_assignment_id,
      classTeacherAssignmentId: attendanceSession.class_teacher_assignment_id,
    });
  }
  if (!["SUBMITTED", "LOCKED"].includes(attendanceSession.status)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Corrections are only required after attendance is submitted. Edit the draft instead.",
    );
  }
  if (entry.status === parsed.data.requestedStatus) {
    throw new AppError("VALIDATION_ERROR", "Requested status must differ from the current status.");
  }

  const { data, error } = await supabase
    .from("academic_attendance_correction_requests")
    .insert({
      institution_id: actor.user.institution_id,
      attendance_entry_id: entry.id,
      original_status: entry.status,
      requested_status: parsed.data.requestedStatus,
      reason: parsed.data.reason.trim(),
      requested_by: actor.user.id,
      status: "PENDING",
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "A pending correction already exists for this entry.");
    }
    logger.error("Correction request create failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId: actor.user.institution_id,
    actorUserId: actor.user.id,
    actorRole: actor.roles[0] ?? null,
    action: "ATTENDANCE_CORRECTION_REQUESTED",
    entityType: "ACADEMIC_ATTENDANCE_CORRECTION_REQUEST",
    entityId: data.id,
    after: data as Record<string, unknown>,
    reason: parsed.data.reason.trim(),
  });

  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "ATTENDANCE_CORRECTION_REQUESTED",
      sourceEntityId: String(data.id),
    });
  } catch {
    // Notification failures must not roll back correction request.
  }

  return data as AcademicAttendanceCorrectionRequest;
}

export async function approveAttendanceCorrection(
  input: z.infer<typeof reviewAttendanceCorrectionSchema>,
) {
  requireConfigured();
  const parsed = reviewAttendanceCorrectionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid correction review.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const actor = await requireAttendanceCorrectionReviewer();
  const supabase = await createAuthenticatedServerClient();

  const { data: before } = await supabase
    .from("academic_attendance_correction_requests")
    .select("*")
    .eq("id", parsed.data.requestId)
    .maybeSingle();

  if (before && before.requested_by === actor.user.id) {
    const { isAcademicAdminSession } = await import("@/server/authz/attendance-access");
    if (!isAcademicAdminSession(actor)) {
      throw new AppError("FORBIDDEN", "You cannot approve your own attendance correction.");
    }
  }

  const { data, error } = await supabase.rpc("apply_academic_attendance_correction", {
    p_request_id: parsed.data.requestId,
    p_review_comment: parsed.data.reviewComment ?? null,
  });

  if (error) {
    const message = error.message ?? "";
    if (message.includes("FORBIDDEN")) {
      throw new AppError("FORBIDDEN");
    }
    if (message.includes("ATTENDANCE_CORRECTION_NOT_PENDING")) {
      throw new AppError("CONFLICT", "This correction is no longer pending.");
    }
    if (message.includes("ATTENDANCE_CORRECTION_STALE")) {
      throw new AppError("CONFLICT", "Attendance changed since this correction was requested.");
    }
    logger.error("Correction approve failed", { code: error.code, message: error.message });
    throw new AppError("INTERNAL_ERROR");
  }

  const row = (Array.isArray(data) ? data[0] : data) as AcademicAttendanceCorrectionRequest;

  await writeAuditLog({
    institutionId: actor.user.institution_id,
    actorUserId: actor.user.id,
    actorRole: actor.roles[0] ?? null,
    action: "ATTENDANCE_CORRECTION_APPROVED",
    entityType: "ACADEMIC_ATTENDANCE_CORRECTION_REQUEST",
    entityId: row.id,
    before: (before as Record<string, unknown> | null) ?? null,
    after: row as unknown as Record<string, unknown>,
    reason: parsed.data.reviewComment ?? null,
  });

  await writeAuditLog({
    institutionId: actor.user.institution_id,
    actorUserId: actor.user.id,
    actorRole: actor.roles[0] ?? null,
    action: "ATTENDANCE_CORRECTED",
    entityType: "ACADEMIC_ATTENDANCE_ENTRY",
    entityId: row.attendance_entry_id,
    metadata: {
      correctionRequestId: row.id,
      from: row.original_status,
      to: row.requested_status,
    },
  });

  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "ATTENDANCE_CORRECTION_DECIDED",
      sourceEntityId: String(row.id),
    });
  } catch {
    // Notification failures must not roll back approval.
  }

  return row;
}

export async function rejectAttendanceCorrection(
  input: z.infer<typeof reviewAttendanceCorrectionSchema>,
) {
  requireConfigured();
  const parsed = reviewAttendanceCorrectionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid correction review.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const actor = await requireAttendanceCorrectionReviewer();
  const supabase = await createAuthenticatedServerClient();

  const { data: before } = await supabase
    .from("academic_attendance_correction_requests")
    .select("*")
    .eq("id", parsed.data.requestId)
    .maybeSingle();

  const { data, error } = await supabase.rpc("reject_academic_attendance_correction", {
    p_request_id: parsed.data.requestId,
    p_review_comment: parsed.data.reviewComment ?? null,
  });

  if (error) {
    const message = error.message ?? "";
    if (message.includes("FORBIDDEN")) {
      throw new AppError("FORBIDDEN");
    }
    if (message.includes("ATTENDANCE_CORRECTION_NOT_PENDING")) {
      throw new AppError("CONFLICT", "This correction is no longer pending.");
    }
    logger.error("Correction reject failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const row = (Array.isArray(data) ? data[0] : data) as AcademicAttendanceCorrectionRequest;

  await writeAuditLog({
    institutionId: actor.user.institution_id,
    actorUserId: actor.user.id,
    actorRole: actor.roles[0] ?? null,
    action: "ATTENDANCE_CORRECTION_REJECTED",
    entityType: "ACADEMIC_ATTENDANCE_CORRECTION_REQUEST",
    entityId: row.id,
    before: (before as Record<string, unknown> | null) ?? null,
    after: row as unknown as Record<string, unknown>,
    reason: parsed.data.reviewComment ?? null,
  });

  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "ATTENDANCE_CORRECTION_DECIDED",
      sourceEntityId: String(row.id),
    });
  } catch {
    // Notification failures must not roll back rejection.
  }

  return row;
}
