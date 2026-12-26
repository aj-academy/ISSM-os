import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  cancelAttendanceSessionSchema,
  declareCollegeLeaveSchema,
  markSessionNotConductedSchema,
  zodFieldErrors,
} from "@/lib/validation/attendance";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  isAcademicAdminSession,
  requireAttendanceCorrectionReviewer,
  requireAttendanceMarker,
} from "@/server/authz/attendance-access";
import { assertCoordinatorAcademicScope } from "@/server/authz/academic-access";
import { hasAnyRole } from "@/types/roles";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AcademicAttendanceCollegeLeave,
  AcademicAttendanceSession,
} from "@/types/attendance";
import type { z } from "zod";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export async function markPeriodSessionNotConducted(
  input: z.infer<typeof markSessionNotConductedSchema>,
) {
  requireConfigured();
  const parsed = markSessionNotConductedSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid class-not-conducted request.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const actor = await requireAttendanceMarker();
  if (
    !isAcademicAdminSession(actor) &&
    !hasAnyRole(actor.roles, ["FACULTY"])
  ) {
    throw new AppError("FORBIDDEN", "Only Faculty can mark assigned period classes not conducted.");
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("academic_attendance_sessions")
    .select("*")
    .eq("id", parsed.data.sessionId)
    .maybeSingle();

  if (before?.status !== "DRAFT") {
    throw new AppError(
      "CONFLICT",
      "Submitted attendance cannot be changed to No Class or Faculty Leave directly. Request Coordinator review.",
    );
  }

  const { data, error } = await supabase.rpc("mark_academic_attendance_session_not_conducted", {
    p_session_id: parsed.data.sessionId,
    p_conduct_status: parsed.data.conductStatus,
    p_reason: parsed.data.reason ?? null,
  });

  if (error) {
    const message = error.message ?? "";
    if (message.includes("FORBIDDEN")) throw new AppError("FORBIDDEN");
    if (message.includes("ATTENDANCE_SESSION_NOT_DRAFT")) {
      throw new AppError(
        "CONFLICT",
        "Submitted attendance cannot be changed to No Class or Faculty Leave directly.",
      );
    }
    if (message.includes("period_wise_only")) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Class Not Conducted applies only to period-wise classes.",
      );
    }
    logger.error("Mark not conducted failed", { code: error.code, message: error.message });
    throw new AppError("INTERNAL_ERROR");
  }

  const row = (Array.isArray(data) ? data[0] : data) as AcademicAttendanceSession;
  const auditAction =
    parsed.data.conductStatus === "NO_CLASS"
      ? "ATTENDANCE_SESSION_MARKED_NO_CLASS"
      : "ATTENDANCE_SESSION_MARKED_FACULTY_LEAVE";

  await writeAuditLog({
    institutionId: actor.user.institution_id,
    actorUserId: actor.user.id,
    actorRole: actor.roles[0] ?? null,
    action: auditAction,
    entityType: "ACADEMIC_ATTENDANCE_SESSION",
    entityId: row.id,
    before: (before as Record<string, unknown> | null) ?? null,
    after: row as unknown as Record<string, unknown>,
    reason: parsed.data.reason ?? null,
  });

  return row;
}

export async function cancelSubmittedAttendanceSession(
  input: z.infer<typeof cancelAttendanceSessionSchema>,
) {
  requireConfigured();
  const parsed = cancelAttendanceSessionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid cancellation.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const actor = await requireAttendanceCorrectionReviewer();
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("academic_attendance_sessions")
    .select("*")
    .eq("id", parsed.data.sessionId)
    .maybeSingle();

  const { data, error } = await supabase.rpc("cancel_academic_attendance_session", {
    p_session_id: parsed.data.sessionId,
    p_reason: parsed.data.reason,
  });

  if (error) {
    const message = error.message ?? "";
    if (message.includes("FORBIDDEN")) throw new AppError("FORBIDDEN");
    if (message.includes("use_not_conducted_for_draft")) {
      throw new AppError("VALIDATION_ERROR", "Use Class Not Conducted for draft period sessions.");
    }
    logger.error("Cancel session failed", { code: error.code, message: error.message });
    throw new AppError("INTERNAL_ERROR");
  }

  const row = (Array.isArray(data) ? data[0] : data) as AcademicAttendanceSession;
  await writeAuditLog({
    institutionId: actor.user.institution_id,
    actorUserId: actor.user.id,
    actorRole: actor.roles[0] ?? null,
    action: "ATTENDANCE_SESSION_CANCELLED",
    entityType: "ACADEMIC_ATTENDANCE_SESSION",
    entityId: row.id,
    before: (before as Record<string, unknown> | null) ?? null,
    after: row as unknown as Record<string, unknown>,
    reason: parsed.data.reason,
  });
  return row;
}

export async function declareCollegeLeave(
  input: z.infer<typeof declareCollegeLeaveSchema>,
) {
  requireConfigured();
  const parsed = declareCollegeLeaveSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid College Leave.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const actor = await requireAttendanceCorrectionReviewer();
  if (!isAcademicAdminSession(actor)) {
    await assertCoordinatorAcademicScope({
      programmeId: parsed.data.programmeId,
      batchId: parsed.data.batchId,
      semesterId: parsed.data.semesterId,
      sectionId: parsed.data.sectionId,
    });
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_college_leave")
    .insert({
      institution_id: actor.user.institution_id,
      attendance_date: parsed.data.attendanceDate,
      programme_id: parsed.data.programmeId,
      batch_id: parsed.data.batchId,
      semester_id: parsed.data.semesterId,
      section_id: parsed.data.sectionId,
      reason: parsed.data.reason.trim(),
      created_by: actor.user.id,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "College Leave is already declared for this section and date.");
    }
    logger.error("College leave create failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const { error: applyError } = await supabase.rpc("apply_academic_attendance_college_leave", {
    p_leave_id: data.id,
  });
  if (applyError) {
    logger.error("College leave apply failed", { code: applyError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId: actor.user.institution_id,
    actorUserId: actor.user.id,
    actorRole: actor.roles[0] ?? null,
    action: "ATTENDANCE_COLLEGE_LEAVE_DECLARED",
    entityType: "ACADEMIC_ATTENDANCE_COLLEGE_LEAVE",
    entityId: data.id,
    after: data as Record<string, unknown>,
    reason: parsed.data.reason.trim(),
  });

  return data as AcademicAttendanceCollegeLeave;
}

export async function findCollegeLeaveForSection(input: {
  attendanceDate: string;
  sectionId: string;
}) {
  requireConfigured();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_college_leave")
    .select("*")
    .eq("attendance_date", input.attendanceDate)
    .eq("section_id", input.sectionId)
    .maybeSingle();
  if (error) {
    // Soft-fail before Phase 9D migration (table missing).
    return null;
  }
  return data as AcademicAttendanceCollegeLeave | null;
}

export async function listCollegeLeaveForDate(attendanceDate: string) {
  requireConfigured();
  await requireAttendanceCorrectionReviewer();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_college_leave")
    .select(
      `*,
      programmes(name),
      batches(name),
      semesters(name),
      sections!inner(name)`,
    )
    .eq("attendance_date", attendanceDate)
    .order("created_at", { ascending: false });
  if (error) {
    // Soft-fail before Phase 9D migration (table missing).
    return [];
  }
  return data ?? [];
}

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name ?? "");
  }
  return "";
}

/** Section scopes a coordinator (or admin) may declare College Leave for. */
export async function listCoordinatorCollegeLeaveSectionOptions() {
  requireConfigured();
  const actor = await requireAttendanceCorrectionReviewer();
  const supabase = await createAuthenticatedServerClient();
  const { anyScopeMatches } = await import("@/lib/academic/scope");

  const { data: enrolments, error } = await supabase
    .from("student_academic_enrolments")
    .select(
      "programme_id, batch_id, semester_id, section_id, programmes(name), batches(name), semesters(name), sections!inner(name)",
    )
    .eq("institution_id", actor.user.institution_id)
    .eq("status", "ACTIVE")
    .limit(500);
  if (error) throw new AppError("INTERNAL_ERROR");

  let scopes: Awaited<ReturnType<typeof import("@/server/authz/academic-access").loadCoordinatorScopes>> | null =
    null;
  if (!isAcademicAdminSession(actor)) {
    const { loadCoordinatorScopes } = await import("@/server/authz/academic-access");
    scopes = await loadCoordinatorScopes(actor);
  }

  const byKey = new Map<
    string,
    {
      programmeId: string;
      batchId: string;
      semesterId: string;
      sectionId: string;
      label: string;
    }
  >();

  for (const row of enrolments ?? []) {
    const programmeId = String(row.programme_id);
    const batchId = String(row.batch_id);
    const semesterId = String(row.semester_id);
    const sectionId = String(row.section_id);
    if (scopes && !anyScopeMatches(scopes, { programmeId, batchId, semesterId, sectionId })) {
      continue;
    }
    const key = `${programmeId}:${batchId}:${semesterId}:${sectionId}`;
    if (byKey.has(key)) continue;
    const label = [nameOf(row.programmes), nameOf(row.batches), nameOf(row.semesters), nameOf(row.sections)]
      .filter(Boolean)
      .join(" · ");
    byKey.set(key, { programmeId, batchId, semesterId, sectionId, label: label || "Section" });
  }

  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Today's (or chosen date) sessions + college-leave rows for coordinator/admin overview. */
export async function listOversightSessionsForDate(attendanceDate: string) {
  requireConfigured();
  const actor = await requireAttendanceCorrectionReviewer();
  const { displayConductOrLifecycle } = await import("@/lib/attendance/policy");
  const { loadSuperAdminCampusView, resolveActorCampusIdForSession } = await import(
    "@/server/services/campuses/access"
  );
  const { isGlobalSuperAdminRole } = await import("@/types/roles");
  const campusId = isGlobalSuperAdminRole(actor.roles)
    ? ((await loadSuperAdminCampusView())?.selected?.id ?? null)
    : (actor.activeCampusIds?.length ?? 0) > 1
      ? await resolveActorCampusIdForSession(actor).catch(() => null)
      : (actor.activeCampusIds?.[0] ?? null);
  const supabase = await createAuthenticatedServerClient();

  let sessionsQuery = supabase
    .from("academic_attendance_sessions")
    .select(
      `id, attendance_date, mode, daily_slot, status, conduct_status, subject_id, section_id,
      programmes(name), sections!inner(name, campus_id), subjects(name)`,
    )
    .eq("attendance_date", attendanceDate)
    .order("updated_at", { ascending: false })
    .limit(200);
  let leavesQuery = supabase
    .from("academic_attendance_college_leave")
    .select(
      `id, attendance_date, section_id, programme_id,
      programmes(name), sections!inner(name, campus_id)`,
    )
    .eq("attendance_date", attendanceDate)
    .limit(200);
  if (campusId) {
    sessionsQuery = sessionsQuery.eq("sections.campus_id", campusId);
    leavesQuery = leavesQuery.eq("sections.campus_id", campusId);
  }

  const [{ data: sessions, error: sessionError }, { data: leaves, error: leaveError }] =
    await Promise.all([sessionsQuery, leavesQuery]);

  if (sessionError) {
    // Pre-9D schema may lack conduct_status until migration applies.
    const fallback = await supabase
      .from("academic_attendance_sessions")
      .select(
        `id, attendance_date, mode, daily_slot, status, subject_id, section_id,
        programmes(name), sections!inner(name), subjects(name)`,
      )
      .eq("attendance_date", attendanceDate)
      .order("updated_at", { ascending: false })
      .limit(200);
    if (fallback.error) throw new AppError("INTERNAL_ERROR");
    const leaveSectionIds = new Set(
      leaveError ? [] : (leaves ?? []).map((row) => String(row.section_id)),
    );
    type OversightRow = import("@/types/attendance").OversightSessionRow;
    const rows: OversightRow[] = [];
    for (const row of fallback.data ?? []) {
      const collegeLeave = leaveSectionIds.has(String(row.section_id));
      rows.push({
        sessionId: String(row.id),
        attendanceDate: String(row.attendance_date),
        mode: row.mode as OversightRow["mode"],
        dailySlot: (row.daily_slot as OversightRow["dailySlot"]) ?? null,
        programmeName: nameOf(row.programmes) || "—",
        sectionName: nameOf(row.sections) || "—",
        subjectName: nameOf(row.subjects) || null,
        lifecycleStatus: row.status as OversightRow["lifecycleStatus"],
        conductStatus: collegeLeave ? "COLLEGE_LEAVE" : "CONDUCTED",
        displayStatus: displayConductOrLifecycle({
          lifecycleStatus: String(row.status),
          conductStatus: collegeLeave ? "COLLEGE_LEAVE" : "CONDUCTED",
          collegeLeave,
        }),
        collegeLeave,
        presentCount: 0,
        absentCount: 0,
        odCount: 0,
      });
    }
    return attachOversightEntryCounts(supabase, rows);
  }

  // leave table may be missing until 9D migration; treat as empty
  const leaveSectionIds = new Set(
    leaveError ? [] : (leaves ?? []).map((row) => String(row.section_id)),
  );
  type OversightRow = import("@/types/attendance").OversightSessionRow;
  const rows: OversightRow[] = [];

  for (const row of sessions ?? []) {
    const collegeLeave =
      leaveSectionIds.has(String(row.section_id)) || row.conduct_status === "COLLEGE_LEAVE";
    rows.push({
      sessionId: String(row.id),
      attendanceDate: String(row.attendance_date),
      mode: row.mode as OversightRow["mode"],
      dailySlot: (row.daily_slot as OversightRow["dailySlot"]) ?? null,
      programmeName: nameOf(row.programmes) || "—",
      sectionName: nameOf(row.sections) || "—",
      subjectName: nameOf(row.subjects) || null,
      lifecycleStatus: row.status as OversightRow["lifecycleStatus"],
      conductStatus: row.conduct_status as OversightRow["conductStatus"],
      displayStatus: displayConductOrLifecycle({
        lifecycleStatus: String(row.status),
        conductStatus: row.conduct_status as OversightRow["conductStatus"],
        collegeLeave,
      }),
      collegeLeave,
      presentCount: 0,
      absentCount: 0,
      odCount: 0,
    });
  }

  for (const leave of leaveError ? [] : leaves ?? []) {
    const already = rows.some(
      (r) => r.collegeLeave && r.sectionName === (nameOf(leave.sections) || "—"),
    );
    if (already) continue;
    rows.push({
      sessionId: null,
      attendanceDate: String(leave.attendance_date),
      mode: "PERIOD_WISE",
      dailySlot: null,
      programmeName: nameOf(leave.programmes) || "—",
      sectionName: nameOf(leave.sections) || "—",
      subjectName: null,
      lifecycleStatus: null,
      conductStatus: "COLLEGE_LEAVE",
      displayStatus: "College Leave",
      collegeLeave: true,
      presentCount: 0,
      absentCount: 0,
      odCount: 0,
    });
  }

  return attachOversightEntryCounts(supabase, rows);
}

async function attachOversightEntryCounts(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  rows: import("@/types/attendance").OversightSessionRow[],
) {
  const sessionIds = rows
    .map((row) => row.sessionId)
    .filter((id): id is string => Boolean(id));
  if (sessionIds.length === 0) return rows;
  const { data, error } = await supabase
    .from("academic_attendance_entries")
    .select("attendance_session_id, status")
    .in("attendance_session_id", sessionIds);
  if (error) return rows;
  const counts = new Map<string, { present: number; absent: number; od: number }>();
  for (const entry of data ?? []) {
    const id = String(entry.attendance_session_id);
    const bucket = counts.get(id) ?? { present: 0, absent: 0, od: 0 };
    const status = String(entry.status ?? "");
    if (status === "PRESENT") bucket.present += 1;
    else if (status === "ABSENT") bucket.absent += 1;
    else if (status === "OD") bucket.od += 1;
    counts.set(id, bucket);
  }
  return rows.map((row) => {
    if (!row.sessionId) return row;
    const bucket = counts.get(row.sessionId);
    if (!bucket) return row;
    return {
      ...row,
      presentCount: bucket.present,
      absentCount: bucket.absent,
      odCount: bucket.od,
    };
  });
}
