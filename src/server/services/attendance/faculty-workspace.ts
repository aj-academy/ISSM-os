import "server-only";
import { classTeacherAssignmentAuthorizesDate } from "@/lib/attendance/class-teacher-access";
import {
  foldFacultyAttendanceSummaryRows,
  type FacultySummarySessionRow,
} from "@/lib/attendance/faculty-summary";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {

  ATTENDANCE_STATUSES,
  type AttendanceDailySlot,
  type AttendanceRosterStudent,
  type AttendanceStatus,
  type FacultyAttendanceSectionOption,
  type FacultyPeriodClassOption,
  type FacultyTwiceDailySessionSummary,
} from "@/types/attendance";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertFacultyAssignmentAccess } from "@/server/authz/academic-access";
import {

  assertAttendanceSectionScope,
  findAuthorizedClassTeacherAssignment,
  requireAttendanceMarker,
} from "@/server/authz/attendance-access";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listOwnFacultyAssignmentsLabeled } from "@/server/services/academic-mapping/assignments";
import { findCollegeLeaveForSection } from "@/server/services/attendance/conduct";
import {

  createPeriodWiseAttendanceSession,
  createTwiceDailyAttendanceSession,
  getAttendanceSession,
  resolveAttendanceCivilDate,
  submitAttendanceSession,
} from "@/server/services/attendance/sessions";
import {
  assertStudentsEligibleForSession,
  listSectionRosterForAttendance,
} from "@/server/services/attendance/entries";
import { resolveOwnFacultyWeek } from "@/server/services/timetable/resolve";
import {
  isPeriodFinishedForAttendance,
  periodFinishBlockedReason,
} from "@/lib/attendance/period-end-gate";
import { clockHmInTimeZone } from "@/lib/timetable/day-of-week";
import { getInstitutionTimezone, institutionCivilToday } from "@/server/services/timetable/timezone";
import type { AcademicAttendanceEntry, AcademicAttendanceSession } from "@/types/attendance";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function isCivilDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}
/** Reject institution-local future dates. Historical dates are not newly restricted. */
export async function assertAttendanceDateNotFuture(institutionId: string, attendanceDate: string) {
  if (!isCivilDate(attendanceDate)) {
    throw new AppError("VALIDATION_ERROR", "Use YYYY-MM-DD civil date.");
  }
  const today = await institutionCivilToday(institutionId);
  if (!today) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Institution timezone is required to resolve attendance dates.",
    );
  }
  if (attendanceDate > today) {
    throw new AppError("VALIDATION_ERROR", "Future attendance dates are not allowed.");
  }
  return today;
}

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name ?? "");
  }
  return "";
}

async function loadCollegeLeaveSectionIds(institutionId: string, attendanceDate: string, sectionIds: string[]) {
  const leaveSections = new Set<string>();
  if (sectionIds.length === 0) return leaveSections;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_college_leave")
    .select("section_id")
    .eq("institution_id", institutionId)
    .eq("attendance_date", attendanceDate)
    .in("section_id", sectionIds);
  if (error) {
    // Table may not exist until Phase 9D migration is applied on DEV.
    logger.error("College leave lookup failed", { code: error.code });
    return leaveSections;
  }
  for (const row of data ?? []) {
    leaveSections.add(String(row.section_id));
  }
  return leaveSections;
}

async function assertNoCollegeLeave(attendanceDate: string, sectionId: string) {
  const leave = await findCollegeLeaveForSection({ attendanceDate, sectionId });
  if (leave) {
    throw new AppError("VALIDATION_ERROR", "College Leave — Attendance not required");
  }
}
/** Unique section contexts from ACTIVE faculty assignments (Faculty marking scope). */
export async function listFacultyAttendanceSectionOptions(): Promise<FacultyAttendanceSectionOption[]> {
  requireConfigured();
  await requireRole(["FACULTY"]);
  const rows = await listOwnFacultyAssignmentsLabeled();
  const bySection = new Map<string, FacultyAttendanceSectionOption>();
  for (const row of rows as Array<Record<string, unknown>>) {
    const programmeId = String(row.programme_id ?? "");
    const batchId = String(row.batch_id ?? "");
    const semesterId = String(row.semester_id ?? "");
    const sectionId = String(row.section_id ?? "");
    const key = `${programmeId}:${batchId}:${semesterId}:${sectionId}`;
    if (!programmeId || !sectionId || bySection.has(key)) continue;
    const programme = nameOf(row.programmes);
    const batch = nameOf(row.batches);
    const semester = nameOf(row.semesters);
    const section = nameOf(row.sections);
    const subject = nameOf(row.subjects);
    bySection.set(key, {
      facultyAssignmentId: String(row.id),
      classTeacherAssignmentId: null,
      accessSource: "SUBJECT_FACULTY",
      programmeId,
      batchId,
      semesterId,
      sectionId,
      subjectId: row.subject_id ? String(row.subject_id) : null,
      subjectName: subject || "—",
      label: [programme, batch, semester, section].filter(Boolean).join(" · ") || "Section",
    });
  }
  return [...bySection.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export async function listFacultyPeriodClassesForDate(attendanceDate: string) {
  requireConfigured();
  const session = await requireRole(["FACULTY"]);
  const civilToday = await assertAttendanceDateNotFuture(session.user.institution_id, attendanceDate);
  const timezone = await getInstitutionTimezone(session.user.institution_id);
  const nowClockHm = timezone ? clockHmInTimeZone(timezone) : null;
  const [assignments, week] = await Promise.all([
    listOwnFacultyAssignmentsLabeled(),
    resolveOwnFacultyWeek(attendanceDate),
  ]);
  const assignmentById = new Map(
    (assignments as Array<Record<string, unknown>>).map((row) => [String(row.id), row]),
  );
  const assignmentIds = new Set(assignmentById.keys());
  const dayRows = week.filter(
    (row) => row.date === attendanceDate && row.status !== "CANCELLED" && assignmentIds.has(row.assignmentId),
  );
  const supabase = await createAuthenticatedServerClient();
  const entryIds = dayRows.map((row) => row.entryId);
  const sectionIds = [
    ...new Set(
      dayRows
        .map((row) => {
          const assignment = assignmentById.get(row.assignmentId);
          return assignment ? String(assignment.section_id ?? "") : "";
        })
        .filter(Boolean),
    ),
  ];
  const sessionByEntry = new Map<string, AcademicAttendanceSession>();
  const sessionsPromise =
    entryIds.length > 0
      ? supabase
          .from("academic_attendance_sessions")
          .select("id, status, conduct_status, timetable_entry_id")
          .eq("institution_id", session.user.institution_id)
          .eq("attendance_date", attendanceDate)
          .eq("mode", "PERIOD_WISE")
          .in("timetable_entry_id", entryIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> });
  const [sessionsResult, leaveSections] = await Promise.all([
    sessionsPromise,
    loadCollegeLeaveSectionIds(session.user.institution_id, attendanceDate, sectionIds),
  ]);
  for (const row of sessionsResult.data ?? []) {
    sessionByEntry.set(String(row.timetable_entry_id), row as AcademicAttendanceSession);
  }
  return dayRows
    .map((row): FacultyPeriodClassOption => {
      const existing = sessionByEntry.get(row.entryId) ?? null;
      const assignment = assignmentById.get(row.assignmentId);
      const programmeId = String(assignment?.programme_id ?? "");
      const batchId = String(assignment?.batch_id ?? "");
      const semesterId = String(assignment?.semester_id ?? "");
      const sectionId = String(assignment?.section_id ?? "");
      const subjectId = assignment?.subject_id ? String(assignment.subject_id) : null;
      const collegeLeave =
        leaveSections.has(sectionId) || existing?.conduct_status === "COLLEGE_LEAVE";
      const gateInput = {
        attendanceDate: row.date,
        endTime: row.endTime,
        civilToday,
        nowClockHm: nowClockHm ?? "00:00",
      };
      const periodEnded = Boolean(nowClockHm) && isPeriodFinishedForAttendance(gateInput);
      const attendanceRecorded =
        existing?.status === "SUBMITTED" || existing?.status === "LOCKED";
      return {
        timetableEntryId: row.entryId,
        facultyAssignmentId: row.assignmentId,
        attendanceDate: row.date,
        startTime: row.startTime,
        endTime: row.endTime,
        subjectName: row.subjectName,
        sectionName: row.sectionName,
        programmeName: row.programmeName,
        semesterName: row.semesterName,
        room: row.room,
        sessionId: existing?.id ?? null,
        sessionStatus: existing?.status ?? null,
        conductStatus: existing?.conduct_status ?? null,
        collegeLeave,
        programmeId,
        batchId,
        semesterId,
        sectionId,
        subjectId,
        periodEnded,
        attendanceRecorded,
        finishBlockedReason: periodEnded
          ? null
          : nowClockHm
            ? periodFinishBlockedReason(gateInput)
            : "Institution timezone is required to finish this class.",
      };
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.subjectName.localeCompare(b.subjectName));
}

export async function findTwiceDailySession(input: {
  attendanceDate: string;
  sectionId: string;
  dailySlot: AttendanceDailySlot;
}) {
  requireConfigured();
  const actor = await requireAttendanceMarker();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_sessions")
    .select("*")
    .eq("institution_id", actor.user.institution_id)
    .eq("attendance_date", input.attendanceDate)
    .eq("section_id", input.sectionId)
    .eq("mode", "TWICE_DAILY")
    .eq("daily_slot", input.dailySlot)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data as AcademicAttendanceSession | null) ?? null;
}

export async function findPeriodWiseSession(input: {
  attendanceDate: string;
  timetableEntryId: string;
}) {
  requireConfigured();
  const actor = await requireAttendanceMarker();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_sessions")
    .select("*")
    .eq("institution_id", actor.user.institution_id)
    .eq("attendance_date", input.attendanceDate)
    .eq("mode", "PERIOD_WISE")
    .eq("timetable_entry_id", input.timetableEntryId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data as AcademicAttendanceSession | null) ?? null;
}

async function loadOwnClassTeacherScope(assignmentId: string, attendanceDate: string) {
  const actor = await requireRole(["FACULTY"]);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("section_class_teacher_assignments")
    .select(
      "id, section_id, sections!inner(batch_id, semester_id, batches!inner(programme_id))",
    )
    .eq("id", assignmentId)
    .eq("faculty_user_id", actor.user.id)
    .eq("institution_id", actor.user.institution_id)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  const section = Array.isArray(data?.sections) ? data.sections[0] : data?.sections;
  const batch = section && (Array.isArray(section.batches) ? section.batches[0] : section.batches);
  if (!data || !section || !batch?.programme_id) {
    throw new AppError("FORBIDDEN", "Faculty must mark attendance through an assigned class.");
  }
  const authorized = await findAuthorizedClassTeacherAssignment({
    programmeId: String(batch.programme_id),
    batchId: String(section.batch_id),
    semesterId: String(section.semester_id),
    sectionId: String(data.section_id),
    attendanceDate,
    classTeacherAssignmentId: assignmentId,
  });
  if (!authorized) {
    throw new AppError("FORBIDDEN", "Faculty must mark attendance through an assigned class.");
  }
  return {
    id: authorized.id,
    programmeId: String(batch.programme_id),
    batchId: String(section.batch_id),
    semesterId: String(section.semester_id),
    sectionId: String(data.section_id),
  };
}

export async function openOrCreateTwiceDailySession(input: {
  attendanceDate: string;
  dailySlot: AttendanceDailySlot;
  facultyAssignmentId?: string;
  classTeacherAssignmentId?: string;
}) {
  requireConfigured();
  const actor = await requireRole(["FACULTY"]);
  await assertAttendanceDateNotFuture(actor.user.institution_id, input.attendanceDate);
  if (Boolean(input.facultyAssignmentId) === Boolean(input.classTeacherAssignmentId)) {
    throw new AppError("VALIDATION_ERROR", "Choose one attendance authorization.");
  }

  if (input.facultyAssignmentId) {
    const assignment = await assertFacultyAssignmentAccess(input.facultyAssignmentId);
    await assertNoCollegeLeave(input.attendanceDate, assignment.section_id);
    const existing = await findTwiceDailySession({
      attendanceDate: input.attendanceDate,
      sectionId: assignment.section_id,
      dailySlot: input.dailySlot,
    });
    if (existing) {
      await assertAttendanceSectionScope({
        programmeId: existing.programme_id,
        batchId: existing.batch_id,
        semesterId: existing.semester_id,
        sectionId: existing.section_id,
        attendanceDate: input.attendanceDate,
        mode: "TWICE_DAILY",
        facultyAssignmentId: input.facultyAssignmentId,
      });
      return existing;
    }
    try {
      return await createTwiceDailyAttendanceSession({
        attendanceDate: input.attendanceDate,
        dailySlot: input.dailySlot,
        programmeId: assignment.programme_id,
        batchId: assignment.batch_id,
        semesterId: assignment.semester_id,
        sectionId: assignment.section_id,
        facultyAssignmentId: assignment.id,
        subjectId: assignment.subject_id,
      });
    } catch (error) {
      if (error instanceof AppError && error.code === "CONFLICT") {
        const raced = await findTwiceDailySession({
          attendanceDate: input.attendanceDate,
          sectionId: assignment.section_id,
          dailySlot: input.dailySlot,
        });
        if (raced) return raced;
      }
      throw error;
    }
  }

  const scope = await loadOwnClassTeacherScope(input.classTeacherAssignmentId!, input.attendanceDate);
  await assertNoCollegeLeave(input.attendanceDate, scope.sectionId);
  const existing = await findTwiceDailySession({
    attendanceDate: input.attendanceDate,
    sectionId: scope.sectionId,
    dailySlot: input.dailySlot,
  });
  if (existing) {
    await assertAttendanceSectionScope({
      programmeId: existing.programme_id,
      batchId: existing.batch_id,
      semesterId: existing.semester_id,
      sectionId: existing.section_id,
      attendanceDate: input.attendanceDate,
      mode: "TWICE_DAILY",
      classTeacherAssignmentId: scope.id,
    });
    return existing;
  }
  try {
    return await createTwiceDailyAttendanceSession({
      attendanceDate: input.attendanceDate,
      dailySlot: input.dailySlot,
      programmeId: scope.programmeId,
      batchId: scope.batchId,
      semesterId: scope.semesterId,
      sectionId: scope.sectionId,
      classTeacherAssignmentId: scope.id,
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "CONFLICT") {
      const raced = await findTwiceDailySession({
        attendanceDate: input.attendanceDate,
        sectionId: scope.sectionId,
        dailySlot: input.dailySlot,
      });
      if (raced) return raced;
    }
    throw error;
  }
}

export async function openOrCreatePeriodWiseSession(input: {
  attendanceDate: string;
  timetableEntryId: string;
  facultyAssignmentId: string;
}) {
  requireConfigured();
  const actor = await requireRole(["FACULTY"]);
  const civilToday = await assertAttendanceDateNotFuture(
    actor.user.institution_id,
    input.attendanceDate,
  );
  const timezone = await getInstitutionTimezone(actor.user.institution_id);
  const nowClockHm = timezone ? clockHmInTimeZone(timezone) : null;
  if (!timezone || !nowClockHm) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Institution timezone is required to finish this class.",
    );
  }
  // Load scheduled end time from the faculty week (authoritative timetable).
  const week = await resolveOwnFacultyWeek(input.attendanceDate);
  const occurrence = week.find(
    (row) =>
      row.entryId === input.timetableEntryId &&
      row.assignmentId === input.facultyAssignmentId &&
      row.date === input.attendanceDate,
  );
  if (!occurrence) {
    throw new AppError("NOT_FOUND", "Timetable period was not found for this faculty.");
  }
  if (occurrence.status === "CANCELLED") {
    throw new AppError("VALIDATION_ERROR", "Cancelled periods cannot take attendance.");
  }
  const gateInput = {
    attendanceDate: input.attendanceDate,
    endTime: occurrence.endTime,
    civilToday,
    nowClockHm,
  };
  if (!isPeriodFinishedForAttendance(gateInput)) {
    throw new AppError(
      "VALIDATION_ERROR",
      periodFinishBlockedReason(gateInput) ?? "Class Finished is not available yet.",
    );
  }
  const assignment = await assertFacultyAssignmentAccess(input.facultyAssignmentId);
  await assertNoCollegeLeave(input.attendanceDate, assignment.section_id);
  const existing = await findPeriodWiseSession({
    attendanceDate: input.attendanceDate,
    timetableEntryId: input.timetableEntryId,
  });
  if (existing) {
    await assertAttendanceSectionScope({
      programmeId: existing.programme_id,
      batchId: existing.batch_id,
      semesterId: existing.semester_id,
      sectionId: existing.section_id,
      attendanceDate: input.attendanceDate,
      mode: "PERIOD_WISE",
      facultyAssignmentId: input.facultyAssignmentId,
    });
    return existing;
  }
  try {
    return await createPeriodWiseAttendanceSession({
      attendanceDate: input.attendanceDate,
      timetableEntryId: input.timetableEntryId,
      facultyAssignmentId: input.facultyAssignmentId,
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "CONFLICT") {
      const raced = await findPeriodWiseSession({
        attendanceDate: input.attendanceDate,
        timetableEntryId: input.timetableEntryId,
      });
      if (raced) return raced;
    }
    throw error;
  }
}

export async function listAttendanceEntriesForSession(sessionId: string) {
  requireConfigured();
  await requireAttendanceMarker();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_entries")
    .select("*")
    .eq("attendance_session_id", sessionId);
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AcademicAttendanceEntry[];
}

export type AttendanceWorkspace = {
  session: AcademicAttendanceSession;
  roster: AttendanceRosterStudent[];
  totals: {
    total: number;
    present: number;
    absent: number;
    od: number;
    unmarked: number;
  };
  readOnly: boolean;
  allowCorrections: boolean;
  collegeLeave: boolean;
};

function profileFromEmbed(value: unknown): { register_number?: string; full_name?: string; status?: string } | null {
  if (!value) return null;
  if (Array.isArray(value)) return (value[0] as typeof value extends Array<infer T> ? T : never) ?? null;
  return value as { register_number?: string; full_name?: string; status?: string };
}

export async function getAttendanceWorkspace(sessionId: string): Promise<AttendanceWorkspace> {
  requireConfigured();
  const session = await getAttendanceSession(sessionId);
  const sectionOptions = await listFacultyAttendanceSectionOptions();
  const matchingAssignment = sectionOptions.find(
    (row) =>
      row.programmeId === session.programme_id &&
      row.batchId === session.batch_id &&
      row.semesterId === session.semester_id &&
      row.sectionId === session.section_id,
  );
  await assertAttendanceSectionScope({
    programmeId: session.programme_id,
    batchId: session.batch_id,
    semesterId: session.semester_id,
    sectionId: session.section_id,
    attendanceDate: session.attendance_date,
    mode: session.mode === "PERIOD_WISE" ? "PERIOD_WISE" : "TWICE_DAILY",
    facultyAssignmentId: matchingAssignment?.facultyAssignmentId ?? session.faculty_assignment_id,
    classTeacherAssignmentId:
      matchingAssignment?.classTeacherAssignmentId ?? session.class_teacher_assignment_id,
  });
  const collegeLeaveRow = await findCollegeLeaveForSection({
    attendanceDate: session.attendance_date,
    sectionId: session.section_id,
  });
  const collegeLeave = Boolean(collegeLeaveRow) || session.conduct_status === "COLLEGE_LEAVE";
  const [rosterRows, entries] = await Promise.all([
    listSectionRosterForAttendance(sessionId),
    listAttendanceEntriesForSession(sessionId),
  ]);
  const byStudent = new Map(entries.map((e) => [e.student_profile_id, e]));
  const roster: AttendanceRosterStudent[] = [];
  for (const row of rosterRows as Array<Record<string, unknown>>) {
    const profile = profileFromEmbed(row.student_profiles);
    if (!profile) continue;
    const studentProfileId = String(row.student_profile_id);
    const entry = byStudent.get(studentProfileId) ?? null;
    roster.push({
      enrolmentId: String(row.id),
      studentProfileId,
      registerNumber: String(profile.register_number ?? "—"),
      fullName: String(profile.full_name ?? "—"),
      status: (entry?.status as AttendanceStatus | undefined) ?? null,
      entryId: entry?.id ?? null,
    });
  }
  roster.sort((a, b) => a.registerNumber.localeCompare(b.registerNumber) || a.fullName.localeCompare(b.fullName));
  const totals = {
    total: roster.length,
    present: roster.filter((r) => r.status === "PRESENT").length,
    absent: roster.filter((r) => r.status === "ABSENT").length,
    od: roster.filter((r) => r.status === "OD").length,
    unmarked: roster.filter((r) => r.status == null).length,
  };
  const conducted = session.conduct_status === "CONDUCTED" && !collegeLeave;
  const readOnly = session.status !== "DRAFT" || !conducted;
  const allowCorrections =
    (session.status === "SUBMITTED" || session.status === "LOCKED") && conducted;
  return {
    session,
    roster,
    totals,
    readOnly,
    allowCorrections,
    collegeLeave,
  };
}

function assertSessionMarkable(session: AcademicAttendanceSession) {
  if (session.status !== "DRAFT") {
    throw new AppError(
      "CONFLICT",
      "Submitted attendance cannot be edited directly. Request a correction instead.",
    );
  }
  if (session.conduct_status !== "CONDUCTED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Attendance cannot be marked when the class was not conducted.",
    );
  }
}

export async function saveAttendanceDraftMarks(input: {
  sessionId: string;
  marks: Array<{ studentProfileId: string; studentEnrolmentId: string; status: AttendanceStatus }>;
}) {
  requireConfigured();
  if (!Array.isArray(input.marks) || input.marks.length === 0) {
    throw new AppError("VALIDATION_ERROR", "No attendance marks to save.");
  }
  for (const mark of input.marks) {
    if (!ATTENDANCE_STATUSES.includes(mark.status)) {
      throw new AppError("VALIDATION_ERROR", "Invalid attendance status.");
    }
  }
  const actor = await requireAttendanceMarker();
  const session = await getAttendanceSession(input.sessionId);
  assertSessionMarkable(session);
  await assertNoCollegeLeave(session.attendance_date, session.section_id);
  await assertAttendanceSectionScope({
    programmeId: session.programme_id,
    batchId: session.batch_id,
    semesterId: session.semester_id,
    sectionId: session.section_id,
    attendanceDate: session.attendance_date,
    mode: session.mode === "PERIOD_WISE" ? "PERIOD_WISE" : "TWICE_DAILY",
    facultyAssignmentId: session.faculty_assignment_id,
    classTeacherAssignmentId: session.class_teacher_assignment_id,
  });

  await assertStudentsEligibleForSession({
    sessionId: input.sessionId,
    students: input.marks.map((mark) => ({
      studentEnrolmentId: mark.studentEnrolmentId,
      studentProfileId: mark.studentProfileId,
    })),
  });

  const supabase = await createAuthenticatedServerClient();

  const nowIso = new Date().toISOString();
  const payload = input.marks.map((mark) => ({
    institution_id: actor.user.institution_id,
    attendance_session_id: input.sessionId,
    student_profile_id: mark.studentProfileId,
    student_enrolment_id: mark.studentEnrolmentId,
    status: mark.status,
    marked_by: actor.user.id,
    marked_at: nowIso,
    updated_by: actor.user.id,
  }));

  const { data: savedRows, error: upsertError } = await supabase
    .from("academic_attendance_entries")
    .upsert(payload, { onConflict: "attendance_session_id,student_profile_id" })
    .select("*");
  if (upsertError || !savedRows) {
    if (upsertError?.message?.includes("ATTENDANCE_SESSION_LOCKED")) {
      throw new AppError(
        "CONFLICT",
        "Submitted attendance cannot be edited directly. Request a correction instead.",
      );
    }
    logger.error("Attendance draft batch upsert failed", { code: upsertError?.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId: actor.user.institution_id,
    actorUserId: actor.user.id,
    actorRole: actor.roles[0] ?? null,
    action: "ATTENDANCE_DRAFT_SAVED",
    entityType: "ACADEMIC_ATTENDANCE_SESSION",
    entityId: input.sessionId,
    metadata: { markedCount: savedRows.length },
  });
  return savedRows as AcademicAttendanceEntry[];
}

export async function submitAttendanceSessionComplete(sessionId: string) {
  requireConfigured();
  const workspace = await getAttendanceWorkspace(sessionId);
  assertSessionMarkable(workspace.session);
  if (workspace.collegeLeave) {
    throw new AppError("VALIDATION_ERROR", "College Leave — Attendance not required");
  }
  if (workspace.totals.unmarked > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      `${workspace.totals.unmarked} student${workspace.totals.unmarked === 1 ? "" : "s"} still need an attendance status.`,
    );
  }
  if (workspace.totals.total === 0) {
    throw new AppError("VALIDATION_ERROR", "No active students were found for this section.");
  }
  return submitAttendanceSession(sessionId);
}

export async function resolveFacultyAttendanceToday() {
  requireConfigured();
  const session = await requireRole(["FACULTY"]);
  return resolveAttendanceCivilDate(session.user.institution_id);
}

export async function listFacultyTwiceDailySummaries(input: {
  attendanceDate: string;
  dailySlot: AttendanceDailySlot;
}) {
  requireConfigured();
  const actor = await requireRole(["FACULTY"]);
  await assertAttendanceDateNotFuture(actor.user.institution_id, input.attendanceDate);
  const sections = await listFacultyAttendanceSectionOptions();
  const supabase = await createAuthenticatedServerClient();
  const timeZone = await getInstitutionTimezone(actor.user.institution_id);
  if (timeZone) {
    const { data: classTeachers, error: classTeacherError } = await supabase
      .from("section_class_teacher_assignments")
      .select(
        "id, section_id, status, effective_from, effective_to, sections!inner(name, batch_id, semester_id, batches!inner(name, programme_id, programmes(name)), semesters(name))",
      )
      .eq("faculty_user_id", actor.user.id)
      .eq("institution_id", actor.user.institution_id)
      .eq("status", "ACTIVE")
      .limit(100);
    if (classTeacherError) {
      logger.error("Class teacher attendance sections failed", { code: classTeacherError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    const seen = new Set(sections.map((section) => section.sectionId));
    for (const row of classTeachers ?? []) {
      if (
        !classTeacherAssignmentAuthorizesDate({
          status: String(row.status),
          effectiveFrom: String(row.effective_from),
          effectiveTo: row.effective_to ? String(row.effective_to) : null,
          attendanceDate: input.attendanceDate,
          timeZone,
        })
      ) {
        continue;
      }
      const sectionId = String(row.section_id);
      if (seen.has(sectionId)) continue;
      const section = Array.isArray(row.sections) ? row.sections[0] : row.sections;
      const batch = section && (Array.isArray(section.batches) ? section.batches[0] : section.batches);
      const programme = batch && (Array.isArray(batch.programmes) ? batch.programmes[0] : batch.programmes);
      const semester = section && (Array.isArray(section.semesters) ? section.semesters[0] : section.semesters);
      if (!section || !batch?.programme_id || !section.batch_id || !section.semester_id) continue;
      seen.add(sectionId);
      sections.push({
        facultyAssignmentId: null,
        classTeacherAssignmentId: String(row.id),
        accessSource: "CLASS_TEACHER",
        programmeId: String(batch.programme_id),
        batchId: String(section.batch_id),
        semesterId: String(section.semester_id),
        sectionId,
        subjectId: null,
        subjectName: "Class Teacher",
        label: [programme?.name, batch.name, semester?.name, section.name].filter(Boolean).join(" · ") || "Section",
      });
    }
  }
  const sectionIds = sections.map((s) => s.sectionId);
  const bySection = new Map<string, AcademicAttendanceSession>();
  if (sectionIds.length > 0) {
    const { data, error } = await supabase
      .from("academic_attendance_sessions")
      .select("*")
      .eq("institution_id", actor.user.institution_id)
      .eq("attendance_date", input.attendanceDate)
      .eq("mode", "TWICE_DAILY")
      .eq("daily_slot", input.dailySlot)
      .in("section_id", sectionIds);
    if (error) {
      logger.error("Twice-daily summary load failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of data ?? []) {
      bySection.set(String(row.section_id), row as AcademicAttendanceSession);
    }
  }
  const leaveSections = await loadCollegeLeaveSectionIds(
    actor.user.institution_id,
    input.attendanceDate,
    sectionIds,
  );
  return sections.map((section): FacultyTwiceDailySessionSummary => {
    const existing = bySection.get(section.sectionId) ?? null;
    const collegeLeave =
      leaveSections.has(section.sectionId) || existing?.conduct_status === "COLLEGE_LEAVE";
    return {
      facultyAssignmentId: section.facultyAssignmentId,
      classTeacherAssignmentId: section.classTeacherAssignmentId,
      accessSource: section.accessSource,
      label: section.label,
      subjectName: section.subjectName,
      sessionId: existing?.id ?? null,
      sessionStatus: existing?.status ?? null,
      conductStatus: existing?.conduct_status ?? null,
      collegeLeave,
      programmeId: section.programmeId,
      batchId: section.batchId,
      semesterId: section.semesterId,
      sectionId: section.sectionId,
    };
  });
}

export type FacultyAttendanceSummary = {
  assignedClasses: number;
  sessionsConducted: number;
  sessionsSubmitted: number;
  sessionsDraft: number;
  bySubject: Array<{
    subjectName: string;
    sectionLabel: string;
    conducted: number;
    submitted: number;
  }>;
};
/** Compact own-assignment summary for Faculty landing (not institution-wide). */
export async function getFacultyOwnAttendanceSummary(input: {
  fromDate: string;
  toDate: string;
}): Promise<FacultyAttendanceSummary> {
  requireConfigured();
  const actor = await requireRole(["FACULTY"]);
  const assignments = await listOwnFacultyAssignmentsLabeled();
  const assignmentIds = (assignments as Array<Record<string, unknown>>).map((row) => String(row.id));
  const supabase = await createAuthenticatedServerClient();
  const { data: classTeacherRows, error: classTeacherError } = await supabase
    .from("section_class_teacher_assignments")
    .select("id, section_id")
    .eq("faculty_user_id", actor.user.id)
    .eq("institution_id", actor.user.institution_id)
    .eq("status", "ACTIVE")
    .limit(100);
  if (classTeacherError) {
    logger.error("Class teacher summary count failed", { code: classTeacherError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const classTeacherAssignmentIds = (classTeacherRows ?? [])
    .map((row) => String(row.id))
    .filter(Boolean);
  const classTeacherSectionIds = new Set(
    (classTeacherRows ?? []).map((row) => String(row.section_id)).filter(Boolean),
  );
  const assignedClasses = new Set([
    ...assignmentIds,
    ...[...classTeacherSectionIds].map((sectionId) => `class-teacher:${sectionId}`),
  ]).size;

  const periodPromise =
    assignmentIds.length > 0
      ? supabase
          .from("academic_attendance_sessions")
          .select(
            "id, status, conduct_status, faculty_assignment_id, class_teacher_assignment_id, subject_id, section_id, mode, subjects(name), sections(name)",
          )
          .eq("institution_id", actor.user.institution_id)
          .eq("mode", "PERIOD_WISE")
          .in("faculty_assignment_id", assignmentIds)
          .gte("attendance_date", input.fromDate)
          .lte("attendance_date", input.toDate)
          .limit(2000)
      : Promise.resolve({ data: [] as FacultySummarySessionRow[], error: null });

  const twiceDailyPromise =
    classTeacherAssignmentIds.length > 0
      ? supabase
          .from("academic_attendance_sessions")
          .select(
            "id, status, conduct_status, faculty_assignment_id, class_teacher_assignment_id, subject_id, section_id, mode, subjects(name), sections(name)",
          )
          .eq("institution_id", actor.user.institution_id)
          .eq("mode", "TWICE_DAILY")
          .in("class_teacher_assignment_id", classTeacherAssignmentIds)
          .gte("attendance_date", input.fromDate)
          .lte("attendance_date", input.toDate)
          .limit(2000)
      : Promise.resolve({ data: [] as FacultySummarySessionRow[], error: null });

  const [periodResult, twiceDailyResult] = await Promise.all([periodPromise, twiceDailyPromise]);
  if (periodResult.error || twiceDailyResult.error) {
    logger.error("Faculty attendance summary load failed", {
      code: periodResult.error?.code ?? twiceDailyResult.error?.code ?? null,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const totals = foldFacultyAttendanceSummaryRows([
    ...((periodResult.data ?? []) as FacultySummarySessionRow[]),
    ...((twiceDailyResult.data ?? []) as FacultySummarySessionRow[]),
  ]);

  return {
    assignedClasses,
    ...totals,
  };
}
