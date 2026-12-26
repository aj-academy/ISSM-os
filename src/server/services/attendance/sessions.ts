import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  createPeriodWiseSessionSchema,
  createTwiceDailySessionSchema,
  zodFieldErrors,
} from "@/lib/validation/attendance";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  assertAttendanceSectionScope,
  requireAttendanceMarker,
} from "@/server/authz/attendance-access";
import { assertFacultyAssignmentAccess } from "@/server/authz/academic-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { getInstitutionTimezone, institutionCivilToday } from "@/server/services/timetable/timezone";
import type { AcademicAttendanceSession } from "@/types/attendance";
import type { z } from "zod";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export async function resolveAttendanceCivilDate(
  institutionId: string,
  explicitDate?: string,
): Promise<string> {
  if (explicitDate) {
    return explicitDate;
  }
  const timezone = await getInstitutionTimezone(institutionId);
  if (!timezone) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Institution timezone is required to resolve attendance dates.",
    );
  }
  const today = await institutionCivilToday(institutionId);
  if (!today) {
    throw new AppError("INTERNAL_ERROR", "Could not resolve institution civil date.");
  }
  return today;
}

export async function createTwiceDailyAttendanceSession(
  input: z.infer<typeof createTwiceDailySessionSchema>,
) {
  requireConfigured();
  const parsed = createTwiceDailySessionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid attendance session.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const session = await assertAttendanceSectionScope({
    programmeId: parsed.data.programmeId,
    batchId: parsed.data.batchId,
    semesterId: parsed.data.semesterId,
    sectionId: parsed.data.sectionId,
    attendanceDate: parsed.data.attendanceDate,
    mode: "TWICE_DAILY",
    facultyAssignmentId: parsed.data.facultyAssignmentId,
    classTeacherAssignmentId: parsed.data.classTeacherAssignmentId,
  });

  const supabase = await createAuthenticatedServerClient();
  // TEST/REAL operational RLS requires session.scope_id to match the teaching
  // assignment scope (see academic_attendance_can_staff_access_session).
  let scopeId: string | null = null;
  if (parsed.data.facultyAssignmentId) {
    const { data: assignment } = await supabase
      .from("faculty_assignments")
      .select("scope_id")
      .eq("id", parsed.data.facultyAssignmentId)
      .maybeSingle();
    scopeId = assignment?.scope_id ? String(assignment.scope_id) : null;
  } else if (parsed.data.classTeacherAssignmentId) {
    const { data: cta } = await supabase
      .from("section_class_teacher_assignments")
      .select("scope_id")
      .eq("id", parsed.data.classTeacherAssignmentId)
      .maybeSingle();
    scopeId = cta?.scope_id ? String(cta.scope_id) : null;
  }

  const row: Record<string, unknown> = {
    institution_id: session.user.institution_id,
    attendance_date: parsed.data.attendanceDate,
    mode: "TWICE_DAILY" as const,
    daily_slot: parsed.data.dailySlot,
    timetable_entry_id: null,
    programme_id: parsed.data.programmeId,
    batch_id: parsed.data.batchId,
    semester_id: parsed.data.semesterId,
    section_id: parsed.data.sectionId,
    faculty_assignment_id: parsed.data.facultyAssignmentId ?? null,
    subject_id: parsed.data.subjectId ?? null,
    status: "DRAFT" as const,
    created_by: session.user.id,
  };
  if (scopeId) {
    row.scope_id = scopeId;
  }
  if (parsed.data.classTeacherAssignmentId) {
    row.class_teacher_assignment_id = parsed.data.classTeacherAssignmentId;
    row.faculty_assignment_id = null;
    row.subject_id = null;
  }

  const { data, error } = await supabase
    .from("academic_attendance_sessions")
    .insert(row)
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new AppError(
        "CONFLICT",
        `A ${parsed.data.dailySlot === "MORNING" ? "Morning" : "Afternoon"} attendance session already exists for this section and date.`,
      );
    }
    logger.error("Attendance TWICE_DAILY session create failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? null,
    action: "ATTENDANCE_SESSION_CREATED",
    entityType: "ACADEMIC_ATTENDANCE_SESSION",
    entityId: data.id,
    after: data as Record<string, unknown>,
  });

  return data as AcademicAttendanceSession;
}

export async function createPeriodWiseAttendanceSession(
  input: z.infer<typeof createPeriodWiseSessionSchema>,
) {
  requireConfigured();
  const parsed = createPeriodWiseSessionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid period attendance session.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const assignment = await assertFacultyAssignmentAccess(parsed.data.facultyAssignmentId);
  const session = await requireAttendanceMarker();
  const supabase = await createAuthenticatedServerClient();

  const { data: entry, error: entryError } = await supabase
    .from("timetable_entries")
    .select("id, institution_id, faculty_assignment_id, status")
    .eq("id", parsed.data.timetableEntryId)
    .maybeSingle();

  if (entryError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!entry || entry.institution_id !== session.user.institution_id) {
    throw new AppError("NOT_FOUND", "Timetable class was not found.");
  }
  if (entry.faculty_assignment_id !== assignment.id) {
    throw new AppError("VALIDATION_ERROR", "Timetable class does not match the faculty assignment.");
  }

  const { data: assignmentScope } = await supabase
    .from("faculty_assignments")
    .select("scope_id")
    .eq("id", assignment.id)
    .maybeSingle();
  const row: Record<string, unknown> = {
    institution_id: session.user.institution_id,
    attendance_date: parsed.data.attendanceDate,
    mode: "PERIOD_WISE" as const,
    daily_slot: null,
    timetable_entry_id: parsed.data.timetableEntryId,
    programme_id: assignment.programme_id,
    batch_id: assignment.batch_id,
    semester_id: assignment.semester_id,
    section_id: assignment.section_id,
    faculty_assignment_id: assignment.id,
    subject_id: assignment.subject_id,
    status: "DRAFT" as const,
    created_by: session.user.id,
  };
  if (assignmentScope?.scope_id) {
    row.scope_id = String(assignmentScope.scope_id);
  }

  const { data, error } = await supabase
    .from("academic_attendance_sessions")
    .insert(row)
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new AppError(
        "CONFLICT",
        "Attendance for this timetable class occurrence already exists.",
      );
    }
    logger.error("Attendance PERIOD_WISE session create failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? null,
    action: "ATTENDANCE_SESSION_CREATED",
    entityType: "ACADEMIC_ATTENDANCE_SESSION",
    entityId: data.id,
    after: data as Record<string, unknown>,
  });

  return data as AcademicAttendanceSession;
}

export async function submitAttendanceSession(sessionId: string) {
  requireConfigured();
  const session = await requireAttendanceMarker();
  const supabase = await createAuthenticatedServerClient();

  const { data: current, error: loadError } = await supabase
    .from("academic_attendance_sessions")
    .select("*")
    .eq("id", sessionId)
    .maybeSingle();
  if (loadError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!current) {
    throw new AppError("NOT_FOUND", "Attendance session was not found.");
  }
  if (current.status !== "DRAFT") {
    throw new AppError("CONFLICT", "Only draft attendance sessions can be submitted.");
  }

  await assertAttendanceSectionScope({
    programmeId: current.programme_id,
    batchId: current.batch_id,
    semesterId: current.semester_id,
    sectionId: current.section_id,
    attendanceDate: current.attendance_date,
    mode: current.mode === "PERIOD_WISE" ? "PERIOD_WISE" : "TWICE_DAILY",
    facultyAssignmentId: current.faculty_assignment_id,
    classTeacherAssignmentId: current.class_teacher_assignment_id,
  });

  const { data, error } = await supabase
    .from("academic_attendance_sessions")
    .update({
      status: "SUBMITTED",
      submitted_by: session.user.id,
      submitted_at: new Date().toISOString(),
    })
    .eq("id", sessionId)
    .eq("status", "DRAFT")
    .select("*")
    .single();

  if (error || !data) {
    logger.error("Attendance submit failed", { code: error?.code });
    throw new AppError("CONFLICT", "Attendance session could not be submitted.");
  }

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? null,
    action: "ATTENDANCE_SESSION_SUBMITTED",
    entityType: "ACADEMIC_ATTENDANCE_SESSION",
    entityId: data.id,
    before: current as Record<string, unknown>,
    after: data as Record<string, unknown>,
  });

  return data as AcademicAttendanceSession;
}

export async function getAttendanceSession(sessionId: string) {
  requireConfigured();
  await requireAttendanceMarker();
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
  return data as AcademicAttendanceSession;
}
