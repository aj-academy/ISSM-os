import "server-only";

import {
  calculateAttendancePercentage,
  DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
  isConductedForCalculation,
  normalizeThresholdPercent,
} from "@/lib/attendance/policy";
import {
  compareStudentAttendanceHistoryRows,
  foldStudentDailyPresence,
  keepStudentAttendanceHistoryRow,
  studentHistoryStatus,
} from "@/lib/attendance/student-history";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { getAttendanceThresholdPercent } from "@/server/services/attendance/settings";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AttendanceConductStatus,
  AttendancePercentageSummary,
  AttendanceStatus,
  StudentAttendanceHistoryRow,
  StudentSubjectAttendanceRow,
} from "@/types/attendance";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function toSummary(
  result: ReturnType<typeof calculateAttendancePercentage>,
): AttendancePercentageSummary {
  return {
    presentCount: result.presentCount,
    absentCount: result.absentCount,
    odCount: result.odCount,
    attendedCount: result.attendedCount,
    countedSessions: result.countedSessions,
    percentage: result.percentage,
    thresholdPercent: result.thresholdPercent,
    meetsThreshold: result.meetsThreshold,
    displayPercentage: result.displayPercentage,
    statusLabel: result.statusLabel,
  };
}

/**
 * Canonical academic attendance % for a student (PERIOD_WISE + CONDUCTED only).
 * Morning/Afternoon (TWICE_DAILY) are never included.
 */
export async function calculateStudentAcademicAttendance(input: {
  studentProfileId: string;
  thresholdPercent?: number;
}): Promise<AttendancePercentageSummary> {
  requireConfigured();
  const supabase = await createAuthenticatedServerClient();
  const thresholdPromise =
    input.thresholdPercent != null
      ? Promise.resolve(normalizeThresholdPercent(input.thresholdPercent))
      : getAttendanceThresholdPercent().then(normalizeThresholdPercent);

  const [{ data, error }, thresholdRaw] = await Promise.all([
    supabase
      .from("academic_attendance_entries")
      .select(
        `
      status,
      academic_attendance_sessions!attendance_session_id!inner(
        mode,
        conduct_status,
        attendance_date
      )
    `,
      )
      .eq("student_profile_id", input.studentProfileId)
      .eq("academic_attendance_sessions.mode", "PERIOD_WISE")
      .eq("academic_attendance_sessions.conduct_status", "CONDUCTED")
      .limit(5000),
    thresholdPromise,
  ]);
  const threshold = thresholdRaw ?? DEFAULT_ATTENDANCE_THRESHOLD_PERCENT;

  if (error) {
    // Pre-9D: conduct_status may be missing — fall back without it (treat as CONDUCTED).
    const fallback = await supabase
      .from("academic_attendance_entries")
      .select(
        `
        status,
        academic_attendance_sessions!attendance_session_id!inner(
          mode,
          attendance_date
        )
      `,
      )
      .eq("student_profile_id", input.studentProfileId)
      .eq("academic_attendance_sessions.mode", "PERIOD_WISE")
      .limit(5000);
    if (fallback.error) throw new AppError("INTERNAL_ERROR");
    const statuses: AttendanceStatus[] = [];
    for (const row of fallback.data ?? []) {
      const session = Array.isArray(row.academic_attendance_sessions)
        ? row.academic_attendance_sessions[0]
        : row.academic_attendance_sessions;
      if (!session || session.mode !== "PERIOD_WISE") continue;
      statuses.push(row.status as AttendanceStatus);
    }
    return toSummary(calculateAttendancePercentage(statuses, threshold));
  }

  const statuses: AttendanceStatus[] = [];
  for (const row of data ?? []) {
    const session = Array.isArray(row.academic_attendance_sessions)
      ? row.academic_attendance_sessions[0]
      : row.academic_attendance_sessions;
    if (!session) continue;
    if (session.mode !== "PERIOD_WISE") continue;
    if (!isConductedForCalculation(session.conduct_status)) continue;
    statuses.push(row.status as AttendanceStatus);
  }

  return toSummary(calculateAttendancePercentage(statuses, threshold));
}

export async function listStudentSubjectAttendance(input: {
  studentProfileId: string;
  thresholdPercent?: number;
}): Promise<StudentSubjectAttendanceRow[]> {
  requireConfigured();
  const supabase = await createAuthenticatedServerClient();
  const thresholdPromise =
    input.thresholdPercent != null
      ? Promise.resolve(normalizeThresholdPercent(input.thresholdPercent))
      : getAttendanceThresholdPercent().then(normalizeThresholdPercent);

  const [{ data, error }, thresholdRaw] = await Promise.all([
    supabase
      .from("academic_attendance_entries")
      .select(
        `
      status,
      academic_attendance_sessions!attendance_session_id!inner(
        mode,
        conduct_status,
        subject_id,
        subjects(name)
      )
    `,
      )
      .eq("student_profile_id", input.studentProfileId)
      .eq("academic_attendance_sessions.mode", "PERIOD_WISE")
      .eq("academic_attendance_sessions.conduct_status", "CONDUCTED")
      .limit(5000),
    thresholdPromise,
  ]);
  const threshold = thresholdRaw ?? DEFAULT_ATTENDANCE_THRESHOLD_PERCENT;

  if (error) throw new AppError("INTERNAL_ERROR");

  const bySubject = new Map<string, AttendanceStatus[] & { name?: string }>();
  const names = new Map<string, string>();

  for (const row of data ?? []) {
    const session = Array.isArray(row.academic_attendance_sessions)
      ? row.academic_attendance_sessions[0]
      : row.academic_attendance_sessions;
    if (!session || session.mode !== "PERIOD_WISE") continue;
    if (!isConductedForCalculation(session.conduct_status)) continue;
    const subjectId = session.subject_id ? String(session.subject_id) : "unknown";
    const subject = Array.isArray(session.subjects) ? session.subjects[0] : session.subjects;
    names.set(subjectId, String(subject?.name ?? "Subject"));
    const list = bySubject.get(subjectId) ?? ([] as AttendanceStatus[]);
    list.push(row.status as AttendanceStatus);
    bySubject.set(subjectId, list as AttendanceStatus[] & { name?: string });
  }

  return [...bySubject.entries()].map(([subjectId, statuses]) => {
    const summary = calculateAttendancePercentage(statuses, threshold);
    return {
      subjectId,
      subjectName: names.get(subjectId) ?? "Subject",
      conductedPeriods: summary.countedSessions,
      presentCount: summary.presentCount,
      odCount: summary.odCount,
      absentCount: summary.absentCount,
      percentage: summary.percentage,
      displayPercentage: summary.displayPercentage,
      meetsThreshold: summary.meetsThreshold,
    };
  });
}

type PeriodAttendanceRow = {
  status: string;
  academic_attendance_sessions:
    | {
        mode?: string | null;
        conduct_status?: string | null;
        subject_id?: string | null;
        subjects?: { name?: string | null } | { name?: string | null }[] | null;
      }
    | Array<{
        mode?: string | null;
        conduct_status?: string | null;
        subject_id?: string | null;
        subjects?: { name?: string | null } | { name?: string | null }[] | null;
      }>
    | null;
};

function derivePeriodAttendance(
  rows: PeriodAttendanceRow[],
  threshold: number,
  requireConducted: boolean,
): { summary: AttendancePercentageSummary; subjects: StudentSubjectAttendanceRow[] } {
  const statuses: AttendanceStatus[] = [];
  const bySubject = new Map<string, AttendanceStatus[]>();
  const names = new Map<string, string>();

  for (const row of rows) {
    const session = Array.isArray(row.academic_attendance_sessions)
      ? row.academic_attendance_sessions[0]
      : row.academic_attendance_sessions;
    if (!session || session.mode !== "PERIOD_WISE") continue;
    if (
      requireConducted &&
      !isConductedForCalculation(session.conduct_status as AttendanceConductStatus)
    ) {
      continue;
    }
    statuses.push(row.status as AttendanceStatus);
    const subjectId = session.subject_id ? String(session.subject_id) : "unknown";
    const subject = Array.isArray(session.subjects) ? session.subjects[0] : session.subjects;
    if (subject?.name) names.set(subjectId, String(subject.name));
    const list = bySubject.get(subjectId) ?? [];
    list.push(row.status as AttendanceStatus);
    bySubject.set(subjectId, list);
  }

  return {
    summary: toSummary(calculateAttendancePercentage(statuses, threshold)),
    subjects: [...bySubject.entries()].map(([subjectId, subjectStatuses]) => {
      const summary = calculateAttendancePercentage(subjectStatuses, threshold);
      return {
        subjectId,
        subjectName: names.get(subjectId) ?? "Subject",
        conductedPeriods: summary.countedSessions,
        presentCount: summary.presentCount,
        odCount: summary.odCount,
        absentCount: summary.absentCount,
        percentage: summary.percentage,
        displayPercentage: summary.displayPercentage,
        meetsThreshold: summary.meetsThreshold,
      };
    }),
  };
}

/**
 * One PERIOD_WISE scan for the student desk. Percentage and subject rows
 * come from the same conducted entries. History and daily presence stay separate.
 */
export async function loadStudentPeriodAttendance(input: {
  studentProfileId: string;
  thresholdPercent?: number;
}): Promise<{ summary: AttendancePercentageSummary; subjects: StudentSubjectAttendanceRow[] }> {
  requireConfigured();
  const supabase = await createAuthenticatedServerClient();
  const thresholdPromise =
    input.thresholdPercent != null
      ? Promise.resolve(normalizeThresholdPercent(input.thresholdPercent))
      : getAttendanceThresholdPercent().then(normalizeThresholdPercent);

  const [{ data, error }, thresholdRaw] = await Promise.all([
    supabase
      .from("academic_attendance_entries")
      .select(
        `
      status,
      academic_attendance_sessions!attendance_session_id!inner(
        mode,
        conduct_status,
        subject_id,
        subjects(name)
      )
    `,
      )
      .eq("student_profile_id", input.studentProfileId)
      .eq("academic_attendance_sessions.mode", "PERIOD_WISE")
      .eq("academic_attendance_sessions.conduct_status", "CONDUCTED")
      .limit(5000),
    thresholdPromise,
  ]);
  const threshold = thresholdRaw ?? DEFAULT_ATTENDANCE_THRESHOLD_PERCENT;

  if (!error) {
    return derivePeriodAttendance((data ?? []) as PeriodAttendanceRow[], threshold, true);
  }

  // Pre-9D: conduct_status may be missing — fall back without it (treat as CONDUCTED).
  const fallback = await supabase
    .from("academic_attendance_entries")
    .select(
      `
      status,
      academic_attendance_sessions!attendance_session_id!inner(
        mode,
        subject_id,
        subjects(name)
      )
    `,
    )
    .eq("student_profile_id", input.studentProfileId)
    .eq("academic_attendance_sessions.mode", "PERIOD_WISE")
    .limit(5000);
  if (fallback.error) throw new AppError("INTERNAL_ERROR");
  return derivePeriodAttendance((fallback.data ?? []) as PeriodAttendanceRow[], threshold, false);
}

export async function listStudentAttendanceHistory(input: {
  studentProfileId: string;
  limit?: number;
}): Promise<StudentAttendanceHistoryRow[]> {
  requireConfigured();
  const supabase = await createAuthenticatedServerClient();
  const limit = input.limit ?? 100;
  const { data, error } = await supabase
    .from("academic_attendance_entries")
    .select(
      `
      status,
      student_profile_id,
      academic_attendance_sessions!attendance_session_id!inner(
        attendance_date,
        mode,
        daily_slot,
        conduct_status,
        subjects(name)
      )
    `,
    )
    .eq("student_profile_id", input.studentProfileId)
    .order("attendance_date", { ascending: false, foreignTable: "academic_attendance_sessions" })
    .limit(limit);

  if (error) throw new AppError("INTERNAL_ERROR");

  const rows: StudentAttendanceHistoryRow[] = [];
  for (const entry of data ?? []) {
    if (String(entry.student_profile_id) !== input.studentProfileId) continue;
    const session = Array.isArray(entry.academic_attendance_sessions)
      ? entry.academic_attendance_sessions[0]
      : entry.academic_attendance_sessions;
    if (!session) continue;
    const subject = Array.isArray(session.subjects) ? session.subjects[0] : session.subjects;
    const mode = session.mode as "TWICE_DAILY" | "PERIOD_WISE";
    const periodLabel =
      mode === "TWICE_DAILY"
        ? session.daily_slot === "AFTERNOON"
          ? "Afternoon"
          : "Morning"
        : "Period";
    const conductStatus = String(session.conduct_status ?? "");
    if (!keepStudentAttendanceHistoryRow(conductStatus, true)) continue;

    rows.push({
      attendanceDate: String(session.attendance_date).slice(0, 10),
      mode,
      dailySlot: session.daily_slot as "MORNING" | "AFTERNOON" | null,
      periodLabel,
      subjectName: String(subject?.name ?? (mode === "TWICE_DAILY" ? "Daily presence" : "—")),
      conductStatus: conductStatus as StudentAttendanceHistoryRow["conductStatus"],
      studentStatus: studentHistoryStatus(
        conductStatus,
        entry.status ? String(entry.status) : null,
      ) as AttendanceStatus | null,
    });
  }

  rows.sort(compareStudentAttendanceHistoryRows);
  return rows.slice(0, limit);
}

export async function listStudentDailyPresence(input: {
  studentProfileId: string;
  limitDays?: number;
}) {
  requireConfigured();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_entries")
    .select(
      `
      status,
      academic_attendance_sessions!attendance_session_id!inner(
        attendance_date,
        mode,
        daily_slot,
        conduct_status
      )
    `,
    )
    .eq("student_profile_id", input.studentProfileId)
    .eq("academic_attendance_sessions.mode", "TWICE_DAILY")
    .eq("academic_attendance_sessions.conduct_status", "CONDUCTED")
    .order("attendance_date", { ascending: false, foreignTable: "academic_attendance_sessions" })
    .limit((input.limitDays ?? 14) * 2);

  if (error) throw new AppError("INTERNAL_ERROR");

  return foldStudentDailyPresence(
    (data ?? []).map((row) => {
      const session = Array.isArray(row.academic_attendance_sessions)
        ? row.academic_attendance_sessions[0]
        : row.academic_attendance_sessions;
      return {
        attendanceDate: session ? String(session.attendance_date) : "",
        mode: session ? String(session.mode) : "",
        dailySlot: session?.daily_slot ? String(session.daily_slot) : null,
        conductStatus: session ? String(session.conduct_status) : "",
        status: row.status ? String(row.status) : null,
      };
    }),
    input.limitDays ?? 14,
  ) as Array<{
    attendanceDate: string;
    morning: AttendanceStatus | null;
    afternoon: AttendanceStatus | null;
  }>;
}

/** Pure helper for unit tests / shared display (example case). */
export function summarizeStatusCounts(
  statuses: AttendanceStatus[],
  thresholdPercent = DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
) {
  return toSummary(calculateAttendancePercentage(statuses, thresholdPercent));
}
