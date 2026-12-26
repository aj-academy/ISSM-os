import "server-only";

import {
  calculateAttendancePercentage,
  displayConductOrLifecycle,
  DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
  isConductedForCalculation,
  normalizeThresholdPercent,
} from "@/lib/attendance/policy";
import type { AttendanceReportFilter } from "@/lib/attendance/report-query";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import {
  isAcademicAdminSession,
  requireAttendanceOversight,
} from "@/server/authz/attendance-access";
import { loadCoordinatorScopes } from "@/server/authz/academic-access";
import { anyScopeMatches } from "@/lib/academic/scope";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadSuperAdminCampusView, resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { getAttendanceThresholdPercent } from "@/server/services/attendance/settings";
import { ATTENDANCE_STATUS_LABELS, type AttendanceStatus } from "@/types/attendance";
import { hasAnyRole, isGlobalSuperAdminRole } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name ?? "");
  }
  if (Array.isArray(value) && value[0]) return nameOf(value[0]);
  return "";
}

function paginate<T>(rows: T[], page: number, pageSize: number) {
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = (safePage - 1) * pageSize;
  return {
    rows: rows.slice(start, start + pageSize),
    total,
    page: safePage,
    pageCount,
    pageSize,
  };
}

async function requireReportViewer() {
  const session = await requireAttendanceOversight();
  return session;
}

async function scopeGuard(session: Awaited<ReturnType<typeof requireReportViewer>>) {
  if (isAcademicAdminSession(session)) return null;
  if (hasAnyRole(session.roles, ["FACULTY_COORDINATOR"])) {
    return loadCoordinatorScopes(session);
  }
  throw new AppError("FORBIDDEN", "You do not have access to this attendance data.");
}

function inScope(
  scopes: Awaited<ReturnType<typeof loadCoordinatorScopes>> | null,
  row: { programmeId: string; batchId: string; semesterId: string; sectionId: string },
) {
  if (!scopes) return true;
  return anyScopeMatches(scopes, row);
}

type EntryRow = {
  status: AttendanceStatus;
  student_profile_id: string;
  academic_attendance_sessions: {
    mode: string;
    conduct_status: string;
    attendance_date: string;
    programme_id: string;
    batch_id: string;
    semester_id: string;
    section_id: string;
    subject_id: string | null;
    daily_slot: string | null;
    status: string;
    programmes?: unknown;
    batches?: unknown;
    semesters?: unknown;
    sections?: unknown;
    subjects?: unknown;
  };
  student_profiles?: { full_name?: string; register_number?: string } | Array<{
    full_name?: string;
    register_number?: string;
  }>;
};

function unwrapSession(row: EntryRow) {
  const session = Array.isArray(row.academic_attendance_sessions)
    ? row.academic_attendance_sessions[0]
    : row.academic_attendance_sessions;
  return session;
}

function unwrapProfile(row: EntryRow) {
  const profile = Array.isArray(row.student_profiles)
    ? row.student_profiles[0]
    : row.student_profiles;
  return profile;
}

async function resolveReportCampusId(
  session: Awaited<ReturnType<typeof requireReportViewer>>,
): Promise<string | null> {
  if (isGlobalSuperAdminRole(session.roles)) {
    return (await loadSuperAdminCampusView())?.selected?.id ?? null;
  }
  if ((session.activeCampusIds?.length ?? 0) > 1) {
    try {
      return await resolveActorCampusIdForSession(session);
    } catch {
      return null;
    }
  }
  return session.activeCampusIds?.[0] ?? null;
}

async function loadPeriodEntries(filter: AttendanceReportFilter) {
  requireConfigured();
  const session = await requireReportViewer();
  const scopes = await scopeGuard(session);
  const supabase = await createAuthenticatedServerClient();
  const campusId = await resolveReportCampusId(session);

  let query = supabase
    .from("academic_attendance_entries")
    .select(
      `
      status,
      student_profile_id,
      student_profiles(full_name, register_number),
      academic_attendance_sessions!attendance_session_id!inner(
        mode,
        conduct_status,
        attendance_date,
        programme_id,
        batch_id,
        semester_id,
        section_id,
        subject_id,
        daily_slot,
        status,
        programmes(name),
        batches(name),
        semesters(name),
        sections!inner(name, campus_id),
        subjects(name)
      )
    `,
    )
    .gte("academic_attendance_sessions.attendance_date", filter.fromDate)
    .lte("academic_attendance_sessions.attendance_date", filter.toDate)
    .eq("academic_attendance_sessions.mode", "PERIOD_WISE")
    .eq("academic_attendance_sessions.conduct_status", "CONDUCTED")
    .limit(20_000);

  if (campusId) {
    query = query.eq("academic_attendance_sessions.sections.campus_id", campusId);
  }

  if (filter.programmeId) query = query.eq("academic_attendance_sessions.programme_id", filter.programmeId);
  if (filter.batchId) query = query.eq("academic_attendance_sessions.batch_id", filter.batchId);
  if (filter.semesterId) query = query.eq("academic_attendance_sessions.semester_id", filter.semesterId);
  if (filter.sectionId) query = query.eq("academic_attendance_sessions.section_id", filter.sectionId);
  if (filter.subjectId) query = query.eq("academic_attendance_sessions.subject_id", filter.subjectId);

  // Prefer DB section filter when coordinator scope is section-bounded.
  if (scopes?.length) {
    const sectionIds = [
      ...new Set(scopes.map((scope) => scope.sectionId).filter((id): id is string => Boolean(id))),
    ];
    if (sectionIds.length > 0 && sectionIds.length <= 50 && !filter.sectionId) {
      query = query.in("academic_attendance_sessions.section_id", sectionIds);
    }
  }

  const [{ data, error }, threshold] = await Promise.all([
    query,
    getAttendanceThresholdPercent(session.user.institution_id),
  ]);
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows = ((data ?? []) as unknown as EntryRow[]).filter((row) => {
    const sess = unwrapSession(row);
    if (!sess || !isConductedForCalculation(sess.conduct_status as never)) return false;
    return inScope(scopes, {
      programmeId: String(sess.programme_id),
      batchId: String(sess.batch_id),
      semesterId: String(sess.semester_id),
      sectionId: String(sess.section_id),
    });
  });

  return { rows, session, threshold: normalizeThresholdPercent(threshold) };
}

/** Lightweight shortage counters for overview cards — no name joins / pagination. */
async function loadShortageOverviewCounts(filter: AttendanceReportFilter) {
  requireConfigured();
  const session = await requireReportViewer();
  const scopes = await scopeGuard(session);
  const supabase = await createAuthenticatedServerClient();
  const campusId = await resolveReportCampusId(session);

  let query = supabase
    .from("academic_attendance_entries")
    .select(
      `
      status,
      student_profile_id,
      academic_attendance_sessions!attendance_session_id!inner(
        conduct_status,
        programme_id,
        batch_id,
        semester_id,
        section_id,
        sections!inner(id, campus_id)
      )
    `,
    )
    .gte("academic_attendance_sessions.attendance_date", filter.fromDate)
    .lte("academic_attendance_sessions.attendance_date", filter.toDate)
    .eq("academic_attendance_sessions.conduct_status", "CONDUCTED")
    .limit(10_000);

  if (campusId) {
    query = query.eq("academic_attendance_sessions.sections.campus_id", campusId);
  }

  if (filter.programmeId) query = query.eq("academic_attendance_sessions.programme_id", filter.programmeId);
  if (filter.batchId) query = query.eq("academic_attendance_sessions.batch_id", filter.batchId);
  if (filter.semesterId) query = query.eq("academic_attendance_sessions.semester_id", filter.semesterId);
  if (filter.sectionId) query = query.eq("academic_attendance_sessions.section_id", filter.sectionId);
  if (filter.subjectId) query = query.eq("academic_attendance_sessions.subject_id", filter.subjectId);

  if (scopes?.length) {
    const sectionIds = [
      ...new Set(scopes.map((scope) => scope.sectionId).filter((id): id is string => Boolean(id))),
    ];
    if (sectionIds.length > 0 && sectionIds.length <= 50 && !filter.sectionId) {
      query = query.in("academic_attendance_sessions.section_id", sectionIds);
    }
  }

  const [{ data, error }, threshold] = await Promise.all([
    query,
    getAttendanceThresholdPercent(session.user.institution_id),
  ]);
  if (error) throw new AppError("INTERNAL_ERROR");

  const byStudent = new Map<string, AttendanceStatus[]>();
  for (const row of (data ?? []) as unknown as EntryRow[]) {
    const sess = unwrapSession(row);
    if (!sess || !isConductedForCalculation(sess.conduct_status as never)) continue;
    if (
      !inScope(scopes, {
        programmeId: String(sess.programme_id),
        batchId: String(sess.batch_id),
        semesterId: String(sess.semester_id),
        sectionId: String(sess.section_id),
      })
    ) {
      continue;
    }
    const id = String(row.student_profile_id);
    const statuses = byStudent.get(id) ?? [];
    statuses.push(row.status);
    byStudent.set(id, statuses);
  }

  let studentsBelow75 = 0;
  let noAttendanceData = 0;
  for (const statuses of byStudent.values()) {
    const summary = calculateAttendancePercentage(statuses, threshold);
    if (!summary.ok || summary.countedSessions === 0) {
      noAttendanceData += 1;
      continue;
    }
    if (!summary.meetsThreshold) studentsBelow75 += 1;
  }
  return { studentsBelow75, noAttendanceData };
}

export type ShortageReportRow = {
  studentProfileId: string;
  registerNumber: string;
  studentName: string;
  programmeName: string;
  batchName: string;
  semesterName: string;
  sectionName: string;
  countedPeriods: number;
  attendedPeriods: number;
  presentCount: number;
  odCount: number;
  absentCount: number;
  percentage: number;
  displayPercentage: string;
  statusLabel: string;
};

export async function listAttendanceShortageReport(filter: AttendanceReportFilter) {
  const { rows, threshold } = await loadPeriodEntries(filter);
  const byStudent = new Map<
    string,
    {
      statuses: AttendanceStatus[];
      registerNumber: string;
      studentName: string;
      programmeName: string;
      batchName: string;
      semesterName: string;
      sectionName: string;
    }
  >();

  for (const row of rows) {
    const sess = unwrapSession(row)!;
    const profile = unwrapProfile(row);
    const id = String(row.student_profile_id);
    const current = byStudent.get(id) ?? {
      statuses: [],
      registerNumber: String(profile?.register_number ?? "—"),
      studentName: String(profile?.full_name ?? "—"),
      programmeName: nameOf(sess.programmes) || "—",
      batchName: nameOf(sess.batches) || "—",
      semesterName: nameOf(sess.semesters) || "—",
      sectionName: nameOf(sess.sections) || "—",
    };
    current.statuses.push(row.status);
    byStudent.set(id, current);
  }

  const search = filter.search?.toLowerCase().trim() ?? "";
  const shortage: ShortageReportRow[] = [];
  let noDataCount = 0;

  for (const [studentProfileId, agg] of byStudent) {
    if (
      search &&
      !agg.studentName.toLowerCase().includes(search) &&
      !agg.registerNumber.toLowerCase().includes(search)
    ) {
      continue;
    }
    const summary = calculateAttendancePercentage(agg.statuses, threshold);
    if (!summary.ok || summary.countedSessions === 0) {
      noDataCount += 1;
      continue;
    }
    if (summary.meetsThreshold) continue;
    shortage.push({
      studentProfileId,
      registerNumber: agg.registerNumber,
      studentName: agg.studentName,
      programmeName: agg.programmeName,
      batchName: agg.batchName,
      semesterName: agg.semesterName,
      sectionName: agg.sectionName,
      countedPeriods: summary.countedSessions,
      attendedPeriods: summary.attendedCount,
      presentCount: summary.presentCount,
      odCount: summary.odCount,
      absentCount: summary.absentCount,
      percentage: summary.percentage ?? 0,
      displayPercentage: summary.displayPercentage ?? "—",
      statusLabel: "Below 75%",
    });
  }

  shortage.sort(
    (a, b) =>
      a.percentage - b.percentage ||
      a.registerNumber.localeCompare(b.registerNumber),
  );

  return {
    ...paginate(shortage, filter.page, filter.pageSize),
    noDataCount,
    thresholdPercent: threshold || DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
  };
}

export type SubjectReportRow = {
  studentProfileId: string;
  registerNumber: string;
  studentName: string;
  subjectId: string;
  subjectName: string;
  countedPeriods: number;
  presentCount: number;
  odCount: number;
  absentCount: number;
  percentage: number | null;
  displayPercentage: string | null;
  statusLabel: string;
};

export async function listSubjectAttendanceReport(filter: AttendanceReportFilter) {
  const { rows, threshold } = await loadPeriodEntries(filter);
  const byKey = new Map<
    string,
    {
      statuses: AttendanceStatus[];
      registerNumber: string;
      studentName: string;
      subjectId: string;
      subjectName: string;
    }
  >();

  for (const row of rows) {
    const sess = unwrapSession(row)!;
    const profile = unwrapProfile(row);
    const subjectId = String(sess.subject_id ?? "unknown");
    const key = `${row.student_profile_id}:${subjectId}`;
    const current = byKey.get(key) ?? {
      statuses: [],
      registerNumber: String(profile?.register_number ?? "—"),
      studentName: String(profile?.full_name ?? "—"),
      subjectId,
      subjectName: nameOf(sess.subjects) || "Subject",
    };
    current.statuses.push(row.status);
    byKey.set(key, current);
  }

  const search = filter.search?.toLowerCase().trim() ?? "";
  const out: SubjectReportRow[] = [];
  for (const [key, agg] of byKey) {
    if (
      search &&
      !agg.studentName.toLowerCase().includes(search) &&
      !agg.registerNumber.toLowerCase().includes(search) &&
      !agg.subjectName.toLowerCase().includes(search)
    ) {
      continue;
    }
    const summary = calculateAttendancePercentage(agg.statuses, threshold);
    out.push({
      studentProfileId: key.split(":")[0]!,
      registerNumber: agg.registerNumber,
      studentName: agg.studentName,
      subjectId: agg.subjectId,
      subjectName: agg.subjectName,
      countedPeriods: summary.countedSessions,
      presentCount: summary.presentCount,
      odCount: summary.odCount,
      absentCount: summary.absentCount,
      percentage: summary.percentage,
      displayPercentage: summary.displayPercentage,
      statusLabel: summary.statusLabel,
    });
  }

  out.sort(
    (a, b) =>
      a.registerNumber.localeCompare(b.registerNumber) ||
      a.subjectName.localeCompare(b.subjectName),
  );
  return paginate(out, filter.page, filter.pageSize);
}

export type SectionReportRow = {
  studentProfileId: string;
  registerNumber: string;
  studentName: string;
  presentCount: number;
  odCount: number;
  absentCount: number;
  percentage: number | null;
  displayPercentage: string | null;
  statusLabel: string;
};

export async function listSectionAttendanceReport(filter: AttendanceReportFilter) {
  if (!filter.sectionId) {
    throw new AppError("VALIDATION_ERROR", "Select a section for this report.");
  }
  const { rows, threshold } = await loadPeriodEntries(filter);
  const byStudent = new Map<
    string,
    { statuses: AttendanceStatus[]; registerNumber: string; studentName: string }
  >();
  for (const row of rows) {
    const profile = unwrapProfile(row);
    const id = String(row.student_profile_id);
    const current = byStudent.get(id) ?? {
      statuses: [],
      registerNumber: String(profile?.register_number ?? "—"),
      studentName: String(profile?.full_name ?? "—"),
    };
    current.statuses.push(row.status);
    byStudent.set(id, current);
  }
  const search = filter.search?.toLowerCase().trim() ?? "";
  const out: SectionReportRow[] = [];
  for (const [studentProfileId, agg] of byStudent) {
    if (
      search &&
      !agg.studentName.toLowerCase().includes(search) &&
      !agg.registerNumber.toLowerCase().includes(search)
    ) {
      continue;
    }
    const summary = calculateAttendancePercentage(agg.statuses, threshold);
    out.push({
      studentProfileId,
      registerNumber: agg.registerNumber,
      studentName: agg.studentName,
      presentCount: summary.presentCount,
      odCount: summary.odCount,
      absentCount: summary.absentCount,
      percentage: summary.percentage,
      displayPercentage: summary.displayPercentage,
      statusLabel: summary.statusLabel,
    });
  }
  out.sort((a, b) => a.registerNumber.localeCompare(b.registerNumber));
  return paginate(out, filter.page, filter.pageSize);
}

export type PeriodSessionReportRow = {
  sessionId: string;
  attendanceDate: string;
  periodLabel: string;
  subjectName: string;
  facultyLabel: string;
  sectionName: string;
  programmeName: string;
  conductLabel: string;
  workflowLabel: string;
  submittedAt: string | null;
};

export async function listPeriodSessionReport(filter: AttendanceReportFilter) {
  requireConfigured();
  const actor = await requireReportViewer();
  const scopes = await scopeGuard(actor);
  const supabase = await createAuthenticatedServerClient();
  const campusId = await resolveReportCampusId(actor);

  let query = supabase
    .from("academic_attendance_sessions")
    .select(
      `
      id, attendance_date, mode, daily_slot, status, conduct_status, submitted_at,
      programme_id, batch_id, semester_id, section_id, subject_id,
      programmes(name), sections!inner(name, campus_id), subjects(name),
      timetable_entries(start_time, end_time)
    `,
    )
    .eq("mode", "PERIOD_WISE")
    .gte("attendance_date", filter.fromDate)
    .lte("attendance_date", filter.toDate)
    .order("attendance_date", { ascending: false })
    .limit(5000);

  if (campusId) query = query.eq("sections.campus_id", campusId);
  if (filter.programmeId) query = query.eq("programme_id", filter.programmeId);
  if (filter.batchId) query = query.eq("batch_id", filter.batchId);
  if (filter.semesterId) query = query.eq("semester_id", filter.semesterId);
  if (filter.sectionId) query = query.eq("section_id", filter.sectionId);
  if (filter.subjectId) query = query.eq("subject_id", filter.subjectId);

  const { data, error } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows: PeriodSessionReportRow[] = [];
  for (const row of data ?? []) {
    if (
      !inScope(scopes, {
        programmeId: String(row.programme_id),
        batchId: String(row.batch_id),
        semesterId: String(row.semester_id),
        sectionId: String(row.section_id),
      })
    ) {
      continue;
    }
    const slot = Array.isArray((row as { timetable_entries?: unknown }).timetable_entries)
      ? ((row as { timetable_entries?: Array<{ start_time?: string; end_time?: string }> }).timetable_entries?.[0] ?? null)
      : ((row as { timetable_entries?: { start_time?: string; end_time?: string } | null }).timetable_entries ?? null);
    const periodLabel =
      slot?.start_time && slot?.end_time
        ? `${String(slot.start_time).slice(0, 5)}–${String(slot.end_time).slice(0, 5)}`
        : "Period";
    rows.push({
      sessionId: String(row.id),
      attendanceDate: String(row.attendance_date),
      periodLabel,
      subjectName: nameOf(row.subjects) || "—",
      facultyLabel: "—",
      sectionName: nameOf(row.sections) || "—",
      programmeName: nameOf(row.programmes) || "—",
      conductLabel: displayConductOrLifecycle({
        lifecycleStatus: String(row.status),
        conductStatus: row.conduct_status as never,
      }),
      workflowLabel:
        row.status === "DRAFT"
          ? "Draft"
          : row.status === "SUBMITTED" || row.status === "LOCKED"
            ? "Submitted"
            : String(row.status),
      submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    });
  }

  return paginate(rows, filter.page, filter.pageSize);
}

export type DailyPresenceReportRow = {
  attendanceDate: string;
  registerNumber: string;
  studentName: string;
  morning: string;
  afternoon: string;
};

export async function listDailyPresenceReport(filter: AttendanceReportFilter) {
  requireConfigured();
  const actor = await requireReportViewer();
  const scopes = await scopeGuard(actor);
  const supabase = await createAuthenticatedServerClient();
  const campusId = await resolveReportCampusId(actor);

  let query = supabase
    .from("academic_attendance_entries")
    .select(
      `
      status,
      student_profile_id,
      student_profiles(full_name, register_number),
      academic_attendance_sessions!attendance_session_id!inner(
        mode, daily_slot, attendance_date, conduct_status,
        programme_id, batch_id, semester_id, section_id,
        sections!inner(id, campus_id)
      )
    `,
    )
    .eq("academic_attendance_sessions.mode", "TWICE_DAILY")
    .gte("academic_attendance_sessions.attendance_date", filter.fromDate)
    .lte("academic_attendance_sessions.attendance_date", filter.toDate)
    .limit(20_000);

  if (campusId) {
    query = query.eq("academic_attendance_sessions.sections.campus_id", campusId);
  }
  if (filter.programmeId) {
    query = query.eq("academic_attendance_sessions.programme_id", filter.programmeId);
  }
  if (filter.batchId) {
    query = query.eq("academic_attendance_sessions.batch_id", filter.batchId);
  }
  if (filter.semesterId) {
    query = query.eq("academic_attendance_sessions.semester_id", filter.semesterId);
  }
  if (filter.sectionId) {
    query = query.eq("academic_attendance_sessions.section_id", filter.sectionId);
  }

  const { data, error } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const byKey = new Map<
    string,
    { registerNumber: string; studentName: string; morning: string; afternoon: string; date: string }
  >();

  for (const row of data ?? []) {
    const sess = Array.isArray(row.academic_attendance_sessions)
      ? row.academic_attendance_sessions[0]
      : row.academic_attendance_sessions;
    if (!sess) continue;
    if (
      !inScope(scopes, {
        programmeId: String(sess.programme_id),
        batchId: String(sess.batch_id),
        semesterId: String(sess.semester_id),
        sectionId: String(sess.section_id),
      })
    ) {
      continue;
    }
    if (sess.conduct_status !== "CONDUCTED") continue;
    const profile = Array.isArray(row.student_profiles)
      ? row.student_profiles[0]
      : row.student_profiles;
    const key = `${row.student_profile_id}:${sess.attendance_date}`;
    const current = byKey.get(key) ?? {
      registerNumber: String(profile?.register_number ?? "—"),
      studentName: String(profile?.full_name ?? "—"),
      morning: "Not Recorded",
      afternoon: "Not Recorded",
      date: String(sess.attendance_date),
    };
    const label = ATTENDANCE_STATUS_LABELS[row.status as AttendanceStatus] ?? String(row.status);
    if (sess.daily_slot === "MORNING") current.morning = label;
    if (sess.daily_slot === "AFTERNOON") current.afternoon = label;
    byKey.set(key, current);
  }

  const search = filter.search?.toLowerCase().trim() ?? "";
  const rows: DailyPresenceReportRow[] = [...byKey.values()]
    .filter(
      (row) =>
        !search ||
        row.studentName.toLowerCase().includes(search) ||
        row.registerNumber.toLowerCase().includes(search),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || a.registerNumber.localeCompare(b.registerNumber),
    )
    .map((row) => ({
      attendanceDate: row.date,
      registerNumber: row.registerNumber,
      studentName: row.studentName,
      morning: row.morning,
      afternoon: row.afternoon,
    }));

  return paginate(rows, filter.page, filter.pageSize);
}

export type PendingSessionReportRow = {
  sessionId: string | null;
  attendanceDate: string;
  periodLabel: string;
  subjectName: string;
  sectionName: string;
  state: string;
};

export async function listPendingAttendanceReport(filter: AttendanceReportFilter) {
  const period = await listPeriodSessionReport({
    ...filter,
    page: 1,
    pageSize: Math.min(5000, Math.max(filter.pageSize, 500)),
  });
  const all: PendingSessionReportRow[] = period.rows
    .map((row) => {
      const state =
        row.conductLabel !== "Conducted" && row.conductLabel !== "—"
          ? row.conductLabel
          : row.workflowLabel === "Submitted"
            ? "Submitted"
            : row.workflowLabel === "Draft"
              ? "Draft"
              : "Not Started";
      return {
        sessionId: row.sessionId,
        attendanceDate: row.attendanceDate,
        periodLabel: row.periodLabel,
        subjectName: row.subjectName,
        sectionName: row.sectionName,
        state,
      };
    })
    .filter((row) => row.state !== "Submitted")
    .sort(
      (a, b) =>
        b.attendanceDate.localeCompare(a.attendanceDate) ||
        a.sectionName.localeCompare(b.sectionName),
    );
  return paginate(all, filter.page, filter.pageSize);
}

export type CorrectionReportRow = {
  id: string;
  requestedAt: string;
  studentName: string;
  registerNumber: string;
  attendanceDate: string;
  slotLabel: string;
  originalStatus: string;
  requestedStatus: string;
  reason: string;
  requestedBy: string;
  decision: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
};

export async function listAttendanceCorrectionsReport(filter: AttendanceReportFilter) {
  requireConfigured();
  const actor = await requireReportViewer();
  const scopes = await scopeGuard(actor);
  const supabase = await createAuthenticatedServerClient();
  const campusId = await resolveReportCampusId(actor);

  let query = supabase
    .from("academic_attendance_correction_requests")
    .select(
      `
      id, original_status, requested_status, reason, status, requested_at, reviewed_at, review_comment,
      requester:users!academic_attendance_correction_requests_requested_by_fkey(full_name),
      reviewer:users!academic_attendance_correction_requests_reviewed_by_fkey(full_name),
      academic_attendance_entries!inner(
        student_profiles(full_name, register_number),
        academic_attendance_sessions!attendance_session_id!inner(
          attendance_date, mode, daily_slot, subject_id,
          programme_id, batch_id, semester_id, section_id,
          subjects(name),
          sections!inner(id, campus_id)
        )
      )
    `,
    )
    .gte("requested_at", `${filter.fromDate}T00:00:00.000Z`)
    .lte("requested_at", `${filter.toDate}T23:59:59.999Z`)
    .order("requested_at", { ascending: false })
    .limit(5000);

  if (campusId) {
    query = query.eq(
      "academic_attendance_entries.academic_attendance_sessions.sections.campus_id",
      campusId,
    );
  }
  if (filter.programmeId) {
    query = query.eq(
      "academic_attendance_entries.academic_attendance_sessions.programme_id",
      filter.programmeId,
    );
  }
  if (filter.batchId) {
    query = query.eq(
      "academic_attendance_entries.academic_attendance_sessions.batch_id",
      filter.batchId,
    );
  }
  if (filter.semesterId) {
    query = query.eq(
      "academic_attendance_entries.academic_attendance_sessions.semester_id",
      filter.semesterId,
    );
  }
  if (filter.sectionId) {
    query = query.eq(
      "academic_attendance_entries.academic_attendance_sessions.section_id",
      filter.sectionId,
    );
  }

  const { data, error } = await query;

  if (error) throw new AppError("INTERNAL_ERROR");

  const search = filter.search?.toLowerCase().trim() ?? "";
  const rows: CorrectionReportRow[] = [];

  for (const row of data ?? []) {
    const entry = Array.isArray(row.academic_attendance_entries)
      ? row.academic_attendance_entries[0]
      : row.academic_attendance_entries;
    const sess = entry
      ? Array.isArray(entry.academic_attendance_sessions)
        ? entry.academic_attendance_sessions[0]
        : entry.academic_attendance_sessions
      : null;
    if (!sess) continue;
    if (
      !inScope(scopes, {
        programmeId: String(sess.programme_id),
        batchId: String(sess.batch_id),
        semesterId: String(sess.semester_id),
        sectionId: String(sess.section_id),
      })
    ) {
      continue;
    }
    const profile = entry
      ? Array.isArray(entry.student_profiles)
        ? entry.student_profiles[0]
        : entry.student_profiles
      : null;
    const studentName = String(profile?.full_name ?? "—");
    const registerNumber = String(profile?.register_number ?? "—");
    if (
      search &&
      !studentName.toLowerCase().includes(search) &&
      !registerNumber.toLowerCase().includes(search)
    ) {
      continue;
    }
    const requester = Array.isArray(row.requester) ? row.requester[0] : row.requester;
    const reviewer = Array.isArray(row.reviewer) ? row.reviewer[0] : row.reviewer;
    const subjectName = nameOf(sess.subjects);
    const slotLabel =
      sess.mode === "TWICE_DAILY"
        ? sess.daily_slot === "AFTERNOON"
          ? "Afternoon"
          : "Morning"
        : subjectName || "Period";
    rows.push({
      id: String(row.id),
      requestedAt: String(row.requested_at),
      studentName,
      registerNumber,
      attendanceDate: String(sess.attendance_date),
      slotLabel,
      originalStatus: ATTENDANCE_STATUS_LABELS[row.original_status as AttendanceStatus] ?? String(row.original_status),
      requestedStatus: ATTENDANCE_STATUS_LABELS[row.requested_status as AttendanceStatus] ?? String(row.requested_status),
      reason: String(row.reason ?? ""),
      requestedBy: String(requester?.full_name ?? "—"),
      decision: String(row.status),
      reviewedBy: reviewer?.full_name ? String(reviewer.full_name) : null,
      reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    });
  }

  return paginate(rows, filter.page, filter.pageSize);
}

export async function listAttendanceReportFilterOptions() {
  requireConfigured();
  const actor = await requireReportViewer();
  const scopes = await scopeGuard(actor);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = actor.user.institution_id;

  const [programmes, batches, semesters, sections] = await Promise.all([
    supabase
      .from("programmes")
      .select("id, name, code")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(200),
    supabase
      .from("batches")
      .select("id, name, programme_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(200),
    supabase
      .from("semesters")
      .select("id, name, programme_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("sequence_no")
      .limit(200),
    supabase
      .from("sections")
      .select("id, name, batch_id, semester_id, campus_id, batches!inner(programme_id)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(400),
  ]);

  const campusId = await resolveReportCampusId(actor);

  if (programmes.error || batches.error || semesters.error || sections.error) {
    throw new AppError("INTERNAL_ERROR");
  }

  const programmeOptions = (programmes.data ?? [])
    .filter((row) => !scopes || scopes.some((s) => !s.programmeId || s.programmeId === row.id))
    .map((row) => ({ id: String(row.id), label: `${row.code} · ${row.name}` }));

  const batchOptions = (batches.data ?? [])
    .filter(
      (row) =>
        !scopes ||
        scopes.some(
          (s) =>
            (!s.programmeId || s.programmeId === row.programme_id) &&
            (!s.batchId || s.batchId === row.id),
        ),
    )
    .map((row) => ({
      id: String(row.id),
      label: String(row.name),
      programmeId: String(row.programme_id),
    }));

  const semesterOptions = (semesters.data ?? [])
    .filter(
      (row) =>
        !scopes ||
        scopes.some(
          (s) =>
            (!s.programmeId || s.programmeId === row.programme_id) &&
            (!s.semesterId || s.semesterId === row.id),
        ),
    )
    .map((row) => ({
      id: String(row.id),
      label: String(row.name),
      programmeId: String(row.programme_id),
    }));

  const sectionOptions = (sections.data ?? [])
    .filter((row) => !campusId || String((row as { campus_id?: string | null }).campus_id ?? "") === campusId)
    .map((row) => {
      const batch = Array.isArray(row.batches) ? row.batches[0] : row.batches;
      return {
        id: String(row.id),
        label: String(row.name),
        batchId: String(row.batch_id),
        semesterId: String(row.semester_id),
        programmeId: String(batch?.programme_id ?? ""),
      };
    })
    .filter(
      (row) =>
        !scopes ||
        anyScopeMatches(scopes, {
          programmeId: row.programmeId,
          batchId: row.batchId,
          semesterId: row.semesterId,
          sectionId: row.id,
        }),
    );

  return { programmes: programmeOptions, batches: batchOptions, semesters: semesterOptions, sections: sectionOptions };
}

export async function getAttendanceOverviewMetrics(
  filter: AttendanceReportFilter,
  options?: { includeShortage?: boolean },
) {
  requireConfigured();
  const supabase = await createAuthenticatedServerClient();
  const actor = await requireReportViewer();
  const scopes = await scopeGuard(actor);
  const campusId = await resolveReportCampusId(actor);
  const includeShortage = options?.includeShortage !== false;

  let sessionsQuery = supabase
    .from("academic_attendance_sessions")
    .select(
      "id, mode, status, conduct_status, programme_id, batch_id, semester_id, section_id, sections!inner(id, campus_id)",
    )
    .gte("attendance_date", filter.fromDate)
    .lte("attendance_date", filter.toDate)
    .limit(5000);

  if (campusId) {
    sessionsQuery = sessionsQuery.eq("sections.campus_id", campusId);
  }
  if (filter.programmeId) sessionsQuery = sessionsQuery.eq("programme_id", filter.programmeId);
  if (filter.batchId) sessionsQuery = sessionsQuery.eq("batch_id", filter.batchId);
  if (filter.semesterId) sessionsQuery = sessionsQuery.eq("semester_id", filter.semesterId);
  if (filter.sectionId) sessionsQuery = sessionsQuery.eq("section_id", filter.sectionId);
  if (filter.subjectId) sessionsQuery = sessionsQuery.eq("subject_id", filter.subjectId);

  if (scopes?.length) {
    const sectionIds = [
      ...new Set(scopes.map((scope) => scope.sectionId).filter((id): id is string => Boolean(id))),
    ];
    if (sectionIds.length > 0 && sectionIds.length <= 50) {
      sessionsQuery = sessionsQuery.in("section_id", sectionIds);
    }
  }

  const sessionsPromise = sessionsQuery;
  const shortagePromise = includeShortage
    ? loadShortageOverviewCounts(filter)
    : Promise.resolve({
        studentsBelow75: 0,
        noAttendanceData: 0,
        incomplete: true as const,
      });

  const [{ data: sessions, error }, shortage] = await Promise.all([
    sessionsPromise,
    shortagePromise,
  ]);
  if (error) throw new AppError("INTERNAL_ERROR");

  let submitted = 0;
  let draft = 0;
  let noClass = 0;
  let facultyLeave = 0;
  let collegeLeave = 0;
  let cancelled = 0;
  let conductedPeriods = 0;

  for (const row of sessions ?? []) {
    if (
      !inScope(scopes, {
        programmeId: String(row.programme_id),
        batchId: String(row.batch_id),
        semesterId: String(row.semester_id),
        sectionId: String(row.section_id),
      })
    ) {
      continue;
    }
    if (row.conduct_status === "NO_CLASS") noClass += 1;
    else if (row.conduct_status === "FACULTY_LEAVE") facultyLeave += 1;
    else if (row.conduct_status === "COLLEGE_LEAVE") collegeLeave += 1;
    else if (row.conduct_status === "CANCELLED") cancelled += 1;
    else if (row.mode === "PERIOD_WISE" && row.conduct_status === "CONDUCTED") {
      conductedPeriods += 1;
      if (row.status === "DRAFT") draft += 1;
      else submitted += 1;
    } else if (row.status === "DRAFT") draft += 1;
    else if (row.status === "SUBMITTED" || row.status === "LOCKED") submitted += 1;
  }

  const shortageIncomplete = "incomplete" in shortage && shortage.incomplete === true;

  return {
    conductedPeriods,
    submittedSessions: submitted,
    draftSessions: draft,
    noClass,
    facultyLeave,
    collegeLeave,
    cancelled,
    studentsBelow75: shortageIncomplete ? 0 : shortage.studentsBelow75,
    noAttendanceData: shortageIncomplete ? 0 : shortage.noAttendanceData,
    // Callers must not paint incomplete shortage totals as definitive zeros.
    studentsBelow75Incomplete: shortageIncomplete,
    noAttendanceDataIncomplete: shortageIncomplete,
  };
}

export { requireReportViewer };
