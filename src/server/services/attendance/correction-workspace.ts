import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import {
  requireAttendanceCorrectionReviewer,
  requireAttendanceMarker,
} from "@/server/authz/attendance-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type {
  AcademicAttendanceCorrectionRequest,
  AttendanceCorrectionListItem,
  AttendanceCorrectionStatus,
  AttendanceStatus,
} from "@/types/attendance";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function mapCorrectionRow(row: Record<string, unknown>): AttendanceCorrectionListItem {
  const entry = (Array.isArray(row.academic_attendance_entries)
    ? row.academic_attendance_entries[0]
    : row.academic_attendance_entries) as Record<string, unknown> | null;
  const profile = entry
    ? ((Array.isArray(entry.student_profiles)
        ? entry.student_profiles[0]
        : entry.student_profiles) as Record<string, unknown> | null)
    : null;
  const session = entry
    ? ((Array.isArray(entry.academic_attendance_sessions)
        ? entry.academic_attendance_sessions[0]
        : entry.academic_attendance_sessions) as Record<string, unknown> | null)
    : null;
  const programme = session
    ? ((Array.isArray(session.programmes) ? session.programmes[0] : session.programmes) as
        | Record<string, unknown>
        | null)
    : null;
  const section = session
    ? ((Array.isArray(session.sections) ? session.sections[0] : session.sections) as
        | Record<string, unknown>
        | null)
    : null;

  return {
    id: String(row.id),
    attendanceEntryId: String(row.attendance_entry_id),
    originalStatus: row.original_status as AttendanceStatus,
    requestedStatus: row.requested_status as AttendanceStatus,
    reason: String(row.reason ?? ""),
    requestedBy: String(row.requested_by),
    requestedAt: String(row.requested_at),
    status: row.status as AttendanceCorrectionStatus,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reviewComment: row.review_comment ? String(row.review_comment) : null,
    studentProfileId: String(entry?.student_profile_id ?? ""),
    studentName: String(profile?.full_name ?? "—"),
    registerNumber: String(profile?.register_number ?? "—"),
    attendanceSessionId: String(entry?.attendance_session_id ?? session?.id ?? ""),
    attendanceDate: String(session?.attendance_date ?? "—"),
    sessionMode: String(session?.mode ?? "—"),
    dailySlot: session?.daily_slot ? String(session.daily_slot) : null,
    programmeName: String(programme?.name ?? "—"),
    sectionName: String(section?.name ?? "—"),
  };
}

const CORRECTION_SELECT = `
  *,
  academic_attendance_entries!inner(
    id,
    student_profile_id,
    attendance_session_id,
    status,
    student_profiles(full_name, register_number),
    academic_attendance_sessions!attendance_session_id!inner(
      id,
      attendance_date,
      mode,
      daily_slot,
      status,
      programmes(name),
      sections!inner(name)
    )
  )
`;

/** Pending (and optionally recent) corrections visible to coordinator/admin via RLS. */
export async function listAttendanceCorrectionsForReview(input?: {
  status?: AttendanceCorrectionStatus | "ALL";
}) {
  requireConfigured();
  await requireAttendanceCorrectionReviewer();
  const supabase = await createAuthenticatedServerClient();
  let query = supabase
    .from("academic_attendance_correction_requests")
    .select(CORRECTION_SELECT)
    .order("requested_at", { ascending: false })
    .limit(200);
  const status = input?.status ?? "PENDING";
  if (status !== "ALL") {
    query = query.eq("status", status);
  }
  const { data, error } = await query;
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => mapCorrectionRow(row as Record<string, unknown>));
}

/** Corrections for entries in one session (Faculty submitted view). */
export async function listAttendanceCorrectionsForSession(sessionId: string) {
  requireConfigured();
  await requireAttendanceMarker();
  const supabase = await createAuthenticatedServerClient();
  const { data: entries, error: entryError } = await supabase
    .from("academic_attendance_entries")
    .select("id")
    .eq("attendance_session_id", sessionId);
  if (entryError) {
    // Faculty can still mark/view the session; correction badges degrade gracefully.
    return [] as AttendanceCorrectionListItem[];
  }
  const entryIds = (entries ?? []).map((row) => String(row.id));
  if (entryIds.length === 0) return [] as AttendanceCorrectionListItem[];

  const { data, error } = await supabase
    .from("academic_attendance_correction_requests")
    .select(CORRECTION_SELECT)
    .in("attendance_entry_id", entryIds)
    .order("requested_at", { ascending: false });
  if (error) {
    return [] as AttendanceCorrectionListItem[];
  }
  return (data ?? []).map((row) => mapCorrectionRow(row as Record<string, unknown>));
}

export async function getAttendanceCorrectionRequest(requestId: string) {
  requireConfigured();
  await requireAttendanceCorrectionReviewer();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("academic_attendance_correction_requests")
    .select(CORRECTION_SELECT)
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Correction request was not found.");
  return mapCorrectionRow(data as Record<string, unknown>);
}

export type { AcademicAttendanceCorrectionRequest };
