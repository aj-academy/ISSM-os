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
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

const SESSION_ROSTER_INELIGIBLE = "Student was not enrolled in this section on the attendance date.";

type SessionRosterRow = {
  enrolment_id: string;
  student_profile_id: string;
  enrolment_status: string;
  register_number: string | null;
  full_name: string | null;
  profile_status: string | null;
};

async function loadSessionRoster(sessionId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_academic_attendance_session_roster", {
    p_session_id: sessionId,
  });
  if (error) {
    logger.error("Attendance session roster failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []) as SessionRosterRow[];
}

export async function assertStudentsEligibleForSession(input: {
  sessionId: string;
  students: Array<{ studentEnrolmentId: string; studentProfileId: string }>;
}) {
  const roster = await loadSessionRoster(input.sessionId);
  const eligible = new Set(roster.map((row) => `${row.enrolment_id}:${row.student_profile_id}`));
  for (const student of input.students) {
    if (!eligible.has(`${student.studentEnrolmentId}:${student.studentProfileId}`)) {
      throw new AppError("VALIDATION_ERROR", SESSION_ROSTER_INELIGIBLE);
    }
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

  await assertStudentsEligibleForSession({
    sessionId: parsed.data.sessionId,
    students: [
      {
        studentEnrolmentId: parsed.data.studentEnrolmentId,
        studentProfileId: parsed.data.studentProfileId,
      },
    ],
  });

  const supabase = await createAuthenticatedServerClient();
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

/** Roster rows via SECURITY DEFINER RPC — caller must already authorize the session. */
export async function listAttendanceSessionRosterRows(sessionId: string) {
  requireConfigured();
  await requireAttendanceMarker();
  return loadSessionRoster(sessionId);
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

  const enrolments = await loadSessionRoster(sessionId);
  return enrolments.map((row) => ({
    id: row.enrolment_id,
    student_profile_id: row.student_profile_id,
    status: row.enrolment_status,
    student_profiles: {
      id: row.student_profile_id,
      register_number: row.register_number,
      full_name: row.full_name,
      status: row.profile_status,
    },
  }));
}
