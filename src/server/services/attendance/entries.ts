import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { markAttendanceEntrySchema, zodFieldErrors } from "@/lib/validation/attendance";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  assertAttendanceSectionScope,
  requireAttendanceMarker,
} from "@/server/authz/attendance-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { AcademicAttendanceEntry } from "@/types/attendance";
import type { z } from "zod";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

async function loadDraftSession(sessionId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_sessions")
    .select("*")
    .eq("id", sessionId)
    .maybeSingle();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Attendance session was not found.");
  }
  if (data.status !== "DRAFT") {
    throw new AppError(
      "CONFLICT",
      "Submitted attendance cannot be edited directly. Request a correction instead.",
    );
  }
  return data;
}

export async function markAttendanceEntry(input: z.infer<typeof markAttendanceEntrySchema>) {
  requireConfigured();
  const parsed = markAttendanceEntrySchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid attendance mark.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const actor = await requireAttendanceMarker();
  const attendanceSession = await loadDraftSession(parsed.data.sessionId);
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

  const supabase = await createAuthenticatedServerClient();
  const { data: enrolment, error: enrolmentError } = await supabase
    .from("student_academic_enrolments")
    .select("id, student_profile_id, programme_id, batch_id, semester_id, section_id, status")
    .eq("id", parsed.data.studentEnrolmentId)
    .eq("institution_id", actor.user.institution_id)
    .maybeSingle();

  if (enrolmentError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!enrolment || enrolment.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Student enrolment is not active.");
  }
  if (enrolment.student_profile_id !== parsed.data.studentProfileId) {
    throw new AppError("VALIDATION_ERROR", "Enrolment does not match the student.");
  }
  if (
    enrolment.programme_id !== attendanceSession.programme_id ||
    enrolment.batch_id !== attendanceSession.batch_id ||
    enrolment.semester_id !== attendanceSession.semester_id ||
    enrolment.section_id !== attendanceSession.section_id
  ) {
    throw new AppError("VALIDATION_ERROR", "Student is not enrolled in this attendance section.");
  }

  const { data: existing } = await supabase
    .from("academic_attendance_entries")
    .select("*")
    .eq("attendance_session_id", parsed.data.sessionId)
    .eq("student_profile_id", parsed.data.studentProfileId)
    .maybeSingle();

  if (existing) {
    const { data, error } = await supabase
      .from("academic_attendance_entries")
      .update({
        status: parsed.data.status,
        updated_by: actor.user.id,
      })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error || !data) {
      if (error?.message?.includes("ATTENDANCE_SESSION_LOCKED")) {
        throw new AppError(
          "CONFLICT",
          "Submitted attendance cannot be edited directly. Request a correction instead.",
        );
      }
      logger.error("Attendance entry update failed", { code: error?.code });
      throw new AppError("INTERNAL_ERROR");
    }
    await writeAuditLog({
      institutionId: actor.user.institution_id,
      actorUserId: actor.user.id,
      actorRole: actor.roles[0] ?? null,
      action: "ATTENDANCE_MARKED",
      entityType: "ACADEMIC_ATTENDANCE_ENTRY",
      entityId: data.id,
      before: existing as Record<string, unknown>,
      after: data as Record<string, unknown>,
    });
    return data as AcademicAttendanceEntry;
  }

  const { data, error } = await supabase
    .from("academic_attendance_entries")
    .insert({
      institution_id: actor.user.institution_id,
      attendance_session_id: parsed.data.sessionId,
      student_profile_id: parsed.data.studentProfileId,
      student_enrolment_id: parsed.data.studentEnrolmentId,
      status: parsed.data.status,
      marked_by: actor.user.id,
      marked_at: new Date().toISOString(),
    })
    .select("*")
    .single();

  if (error || !data) {
    logger.error("Attendance entry insert failed", { code: error?.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId: actor.user.institution_id,
    actorUserId: actor.user.id,
    actorRole: actor.roles[0] ?? null,
    action: "ATTENDANCE_MARKED",
    entityType: "ACADEMIC_ATTENDANCE_ENTRY",
    entityId: data.id,
    after: data as Record<string, unknown>,
  });

  return data as AcademicAttendanceEntry;
}

export async function listSectionRosterForAttendance(sessionId: string) {
  requireConfigured();
  await requireAttendanceMarker();
  const supabase = await createAuthenticatedServerClient();
  const { data: attendanceSession, error } = await supabase
    .from("academic_attendance_sessions")
    .select("programme_id, batch_id, semester_id, section_id, institution_id")
    .eq("id", sessionId)
    .maybeSingle();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!attendanceSession) {
    throw new AppError("NOT_FOUND", "Attendance session was not found.");
  }

  const { data: enrolments, error: enrolError } = await supabase
    .from("student_academic_enrolments")
    .select(
      "id, student_profile_id, status, student_profiles(id, register_number, full_name, status)",
    )
    .eq("institution_id", attendanceSession.institution_id)
    .eq("programme_id", attendanceSession.programme_id)
    .eq("batch_id", attendanceSession.batch_id)
    .eq("semester_id", attendanceSession.semester_id)
    .eq("section_id", attendanceSession.section_id)
    .eq("status", "ACTIVE");

  if (enrolError) {
    throw new AppError("INTERNAL_ERROR");
  }

  return (enrolments ?? []).filter((row) => {
    const profile = Array.isArray(row.student_profiles)
      ? row.student_profiles[0]
      : row.student_profiles;
    return profile && (profile as { status?: string }).status === "ACTIVE";
  });
}
