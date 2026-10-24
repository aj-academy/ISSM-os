import "server-only";

import {
  calculateAttendancePercentage,
  DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
  isConductedForCalculation,
  normalizeThresholdPercent,
} from "@/lib/attendance/policy";
import { keepStudentAttendanceHistoryRow } from "@/lib/attendance/student-history";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { getAttendanceThresholdPercent } from "@/server/services/attendance/settings";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AttendancePercentageSummary,
  AttendanceStatus,
  StudentAttendanceHistoryRow,
  StudentSubjectAttendanceRow,
} from "@/types/attendance";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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

export async function listStudentAttendanceHistory(input: {
  studentProfileId: string;
  limit?: number;
}): Promise<StudentAttendanceHistoryRow[]> {
  requireConfigured();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_sessions")
    .select(
      `
      attendance_date,
      mode,
      daily_slot,
      conduct_status,
      subjects(name),
      academic_attendance_entries!attendance_session_id(
        status,
        student_profile_id
      )
    `,
    )
    .eq("academic_attendance_entries.student_profile_id", input.studentProfileId)
    .order("attendance_date", { ascending: false })
    .limit(input.limit ?? 100);

  if (error) throw new AppError("INTERNAL_ERROR");

  const rows: StudentAttendanceHistoryRow[] = [];
  for (const session of data ?? []) {
    const entries = Array.isArray(session.academic_attendance_entries)
      ? session.academic_attendance_entries
      : session.academic_attendance_entries
        ? [session.academic_attendance_entries]
        : [];
    const mine = entries.find((e) => String(e.student_profile_id) === input.studentProfileId);
    const subject = Array.isArray(session.subjects) ? session.subjects[0] : session.subjects;
    const mode = session.mode as "TWICE_DAILY" | "PERIOD_WISE";
    const periodLabel =
      mode === "TWICE_DAILY"
        ? session.daily_slot === "AFTERNOON"
          ? "Afternoon"
          : "Morning"
        : "Period";

    // Skip non-conducted without misrepresenting as student absence unless we want history line
    if (!keepStudentAttendanceHistoryRow(String(session.conduct_status), Boolean(mine))) continue;

    if (session.conduct_status !== "CONDUCTED") {
      rows.push({
        attendanceDate: String(session.attendance_date),
        mode,
        dailySlot: session.daily_slot as "MORNING" | "AFTERNOON" | null,
        periodLabel,
        subjectName: String(subject?.name ?? (mode === "TWICE_DAILY" ? "Daily presence" : "—")),
        conductStatus: session.conduct_status,
        studentStatus: null,
      });
      continue;
    }

    if (!mine) continue;
    rows.push({
      attendanceDate: String(session.attendance_date),
      mode,
      dailySlot: session.daily_slot as "MORNING" | "AFTERNOON" | null,
      periodLabel,
      subjectName: String(subject?.name ?? (mode === "TWICE_DAILY" ? "Daily presence" : "—")),
      conductStatus: "CONDUCTED",
      studentStatus: mine.status as AttendanceStatus,
    });
  }

  return rows;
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

  const byDate = new Map<
    string,
    { morning: AttendanceStatus | null; afternoon: AttendanceStatus | null }
  >();

  for (const row of data ?? []) {
    const session = Array.isArray(row.academic_attendance_sessions)
      ? row.academic_attendance_sessions[0]
      : row.academic_attendance_sessions;
    if (!session || session.mode !== "TWICE_DAILY") continue;
    if (session.conduct_status !== "CONDUCTED") continue;
    const date = String(session.attendance_date);
    const current = byDate.get(date) ?? { morning: null, afternoon: null };
    if (session.daily_slot === "MORNING") current.morning = row.status as AttendanceStatus;
    if (session.daily_slot === "AFTERNOON") current.afternoon = row.status as AttendanceStatus;
    byDate.set(date, current);
  }

  return [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, input.limitDays ?? 14)
    .map(([attendanceDate, slots]) => ({
      attendanceDate,
      morning: slots.morning,
      afternoon: slots.afternoon,
    }));
}

/** Pure helper for unit tests / shared display (example case). */
export function summarizeStatusCounts(
  statuses: AttendanceStatus[],
  thresholdPercent = DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
) {
  return toSummary(calculateAttendancePercentage(statuses, thresholdPercent));
}
