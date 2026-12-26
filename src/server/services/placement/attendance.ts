import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import type { PlacementAttendanceSummary } from "@/lib/placement/hiring-flow";
import {
  attendanceListOffset,
  type AttendanceListQuery,
  type AttendanceRosterQuery,
} from "@/lib/placement/attendance-query";
import { sanitizeSearchTerm } from "@/lib/search";
import { attendanceMarkSchema, zodFieldErrors } from "@/lib/validation/placement";
import {
  assertCanManagePlacementAttendance,
  assertCanViewOwnPlacementAttendance,
  assertCanViewPlacementAttendance,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  currentPlacementJourneyIdentityId,
  journeyIdentityIdsMatchingSearch,
  journeyProfileLabel,
  loadPlacementJourneyStudentDisplays,
} from "@/server/services/placement/journey-student-display";
import { resolvePlacementSelectedCampusContext } from "@/server/services/placement/campus-scope";
import {
  type PlacementAttendanceListItem,
  type PlacementAttendanceRosterItem,
  type PlacementAttendanceStatus,
  type PlacementDriveAttendance,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

type Authed = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

function assertUuid(value: string, message: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError("NOT_FOUND", message);
  }
}

function mapAttendanceRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_ATTENDANCE_UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_ATTENDANCE_INACTIVE")) {
    throw new AppError("FORBIDDEN", "This account is inactive.");
  }
  if (message.includes("PLACEMENT_ATTENDANCE_FORBIDDEN")) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can mark placement drive attendance.",
    );
  }
  if (message.includes("PLACEMENT_ATTENDANCE_DRIVE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  if (message.includes("PLACEMENT_ATTENDANCE_DRIVE_NOT_IN_PROGRESS")) {
    throw new AppError("VALIDATION_ERROR", "Attendance can only be marked while the drive is in progress.");
  }
  if (message.includes("PLACEMENT_ATTENDANCE_STUDENT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Student was not found.");
  }
  if (message.includes("PLACEMENT_ATTENDANCE_REGISTRATION_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Registration was not found.");
  }
  if (message.includes("PLACEMENT_ATTENDANCE_STUDENT_NOT_REGISTERED")) {
    throw new AppError("VALIDATION_ERROR", "Only registered students can receive drive attendance.");
  }
  if (message.includes("PLACEMENT_ATTENDANCE_INVALID_STATUS")) {
    throw new AppError("VALIDATION_ERROR", "Choose Present or Absent.");
  }
  if (message.includes("PLACEMENT_ATTENDANCE_ALREADY_MARKED")) {
    throw new AppError("CONFLICT", "Attendance is already marked with this status.");
  }
  if (message.includes("PLACEMENT_ATTENDANCE_CORRECTION_REASON_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A correction reason is required.", {
      fieldErrors: { reason: "Enter a correction reason." },
    });
  }
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "Attendance is already marked for this student on this drive.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function mapAttendance(row: Record<string, unknown>): PlacementDriveAttendance {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    student_id: String(row.student_id),
    registration_id: String(row.registration_id),
    status: String(row.status) as PlacementAttendanceStatus,
    marked_at: String(row.marked_at),
    marked_by_user_id: String(row.marked_by_user_id),
    remarks: row.remarks == null ? null : String(row.remarks),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    corrected: row.corrected === true,
  };
}

async function loadStudentProfile(supabase: Authed, userId: string) {
  const { data, error } = await supabase
    .from("student_profiles")
    .select("id, institution_id, status, register_number, full_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logger.error("Placement attendance student profile lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data;
}

export async function markPlacementDriveAttendance(input: unknown) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementAttendance(session.roles);
  const parsed = attendanceMarkSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("mark_placement_drive_attendance", {
    p_drive_id: parsed.data.driveId,
    p_student_id: parsed.data.studentId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason,
    p_remarks: parsed.data.remarks,
  });
  if (error) {
    mapAttendanceRpcError(error);
  }
  return mapAttendance((data ?? {}) as Record<string, unknown>);
}

export async function listPlacementDriveAttendance(query: AttendanceListQuery) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementAttendance(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const from = attendanceListOffset(query);
  let request = supabase
    .from("placement_drive_attendance")
    .select(
      "id, drive_id, student_id, registration_id, status, marked_at, marked_by_user_id, remarks, placement_drives(drive_code, title, placement_companies!placement_drives_company_id_fkey(company_name)), placement_registrations(status)",
      { count: "exact" },
    )
    .eq("institution_id", session.user.institution_id)
    .order("marked_at", { ascending: false })
    .range(from, from + query.pageSize - 1);

  if (query.driveId) {
    assertUuid(query.driveId, "Drive was not found.");
    request = request.eq("drive_id", query.driveId);
  }
  if (query.filter === "PRESENT" || query.filter === "ABSENT") {
    request = request.eq("status", query.filter);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const identityIds = await journeyIdentityIdsMatchingSearch(
      supabase,
      session.user.institution_id,
      term,
    );
    if (identityIds.length === 0) return { items: [], total: 0 };
    request = request.in("student_id", identityIds);
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Placement attendance admin list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    (data ?? []).map((row) => String(row.student_id)),
  );

  const items: PlacementAttendanceListItem[] = (data ?? []).map((row) => {
    const student = journeyProfileLabel(displays.get(String(row.student_id)));
    const nestedDrive = row.placement_drives as
      | {
          drive_code?: string;
          title?: string;
          placement_companies?: { company_name?: string } | { company_name?: string }[] | null;
        }
      | {
          drive_code?: string;
          title?: string;
          placement_companies?: { company_name?: string } | { company_name?: string }[] | null;
        }[]
      | null;
    const drive = Array.isArray(nestedDrive) ? nestedDrive[0] : nestedDrive;
    const nestedCompany = drive?.placement_companies ?? null;
    const company = Array.isArray(nestedCompany) ? nestedCompany[0] : nestedCompany;
    const nestedRegistration = row.placement_registrations as
      | { status?: string }
      | { status?: string }[]
      | null;
    const registration = Array.isArray(nestedRegistration)
      ? nestedRegistration[0]
      : nestedRegistration;
    return {
      id: String(row.id),
      drive_id: String(row.drive_id),
      student_id: String(row.student_id),
      registration_id: String(row.registration_id),
      status: String(row.status) as PlacementAttendanceStatus,
      marked_at: String(row.marked_at),
      marked_by_user_id: String(row.marked_by_user_id),
      remarks: row.remarks == null ? null : String(row.remarks),
      student_profiles: student
        ? {
            register_number: String(student.register_number ?? ""),
            full_name: String(student.full_name ?? ""),
          }
        : null,
      placement_drives: drive
        ? {
            drive_code: String(drive.drive_code ?? ""),
            title: String(drive.title ?? ""),
            placement_companies: company ? { company_name: String(company.company_name ?? "") } : null,
          }
        : null,
      placement_registrations: registration
        ? { status: String(registration.status ?? "") }
        : null,
    };
  });
  return { items, total: count ?? 0 };
}

export async function listPlacementDriveAttendanceRoster(query: AttendanceRosterQuery) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementAttendance(session.roles);
  assertUuid(query.driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { campusId } = await resolvePlacementSelectedCampusContext(session, { supabase });
  const from = attendanceListOffset(query);

  // Marked filters page from attendance rows (REGISTERED enforced via registration join).
  if (query.filter === "PRESENT" || query.filter === "ABSENT") {
    let markedRequest = supabase
      .from("placement_drive_attendance")
      .select(
        "id, student_id, registration_id, status, marked_at, marked_by_user_id, remarks, placement_registrations!placement_drive_attendance_registration_id_fkey!inner(status, campus_id)",
        { count: "exact" },
      )
      .eq("institution_id", session.user.institution_id)
      .eq("drive_id", query.driveId)
      .eq("status", query.filter)
      .eq("placement_registrations.status", "REGISTERED")
      .order("marked_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + query.pageSize - 1);

    if (campusId) {
      markedRequest = markedRequest.eq("placement_registrations.campus_id", campusId);
    }

    if (query.search) {
      const term = sanitizeSearchTerm(query.search);
      const identityIds = await journeyIdentityIdsMatchingSearch(
        supabase,
        session.user.institution_id,
        term,
      );
      if (identityIds.length === 0) return { items: [], total: 0 };
      markedRequest = markedRequest.in("student_id", identityIds);
    }

    const { data, error, count } = await markedRequest;
    if (error) {
      logger.error("Placement attendance marked roster failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    const displays = await loadPlacementJourneyStudentDisplays(
      supabase,
      session.user.institution_id,
      (data ?? []).map((row) => String(row.student_id)),
    );

    const items: PlacementAttendanceRosterItem[] = (data ?? []).map((row) => {
      const student = journeyProfileLabel(displays.get(String(row.student_id)));
      return {
        registration_id: String(row.registration_id),
        student_id: String(row.student_id),
        register_number: String(student?.register_number ?? ""),
        full_name: String(student?.full_name ?? ""),
        registration_status: "REGISTERED" as const,
        attendance_id: String(row.id),
        attendance_status: String(row.status) as PlacementAttendanceStatus,
        marked_at: String(row.marked_at),
        marked_by_user_id: String(row.marked_by_user_id),
        remarks: row.remarks == null ? null : String(row.remarks),
      };
    });
    return { items, total: count ?? 0 };
  }

  // ALL / UNMARKED originate from REGISTERED registrations, left-joining attendance.
  let request = supabase
    .from("placement_registrations")
    .select(
      "id, student_id, status, placement_drive_attendance!placement_drive_attendance_registration_id_fkey(id, status, marked_at, marked_by_user_id, remarks)",
      { count: "exact" },
    )
    .eq("institution_id", session.user.institution_id)
    .eq("drive_id", query.driveId)
    .eq("status", "REGISTERED")
    .order("responded_at", { ascending: true })
    .order("id", { ascending: true })
    .range(from, from + query.pageSize - 1);

  if (campusId) {
    request = request.eq("campus_id", campusId);
  }
  if (query.filter === "UNMARKED") {
    request = request.is("placement_drive_attendance", null);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const identityIds = await journeyIdentityIdsMatchingSearch(
      supabase,
      session.user.institution_id,
      term,
    );
    if (identityIds.length === 0) return { items: [], total: 0 };
    request = request.in("student_id", identityIds);
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Placement attendance roster failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    (data ?? []).map((row) => String(row.student_id)),
  );

  const items: PlacementAttendanceRosterItem[] = (data ?? []).map((row) => {
    const student = journeyProfileLabel(displays.get(String(row.student_id)));
    const nestedAttendance = row.placement_drive_attendance as
      | {
          id?: string;
          status?: string;
          marked_at?: string;
          marked_by_user_id?: string;
          remarks?: string | null;
        }
      | {
          id?: string;
          status?: string;
          marked_at?: string;
          marked_by_user_id?: string;
          remarks?: string | null;
        }[]
      | null;
    const attendance = Array.isArray(nestedAttendance) ? nestedAttendance[0] : nestedAttendance;
    return {
      registration_id: String(row.id),
      student_id: String(row.student_id),
      register_number: String(student?.register_number ?? ""),
      full_name: String(student?.full_name ?? ""),
      registration_status: "REGISTERED" as const,
      attendance_id: attendance?.id ? String(attendance.id) : null,
      attendance_status: attendance?.status
        ? (String(attendance.status) as PlacementAttendanceStatus)
        : null,
      marked_at: attendance?.marked_at ? String(attendance.marked_at) : null,
      marked_by_user_id: attendance?.marked_by_user_id
        ? String(attendance.marked_by_user_id)
        : null,
      remarks: attendance?.remarks == null ? null : String(attendance.remarks),
    };
  });

  return { items, total: count ?? 0 };
}

export async function summarizePlacementDriveAttendance(
  driveId: string,
): Promise<PlacementAttendanceSummary> {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementAttendance(session.roles);
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { campusId } = await resolvePlacementSelectedCampusContext(session, { supabase });
  let request = supabase
    .from("placement_registrations")
    .select(
      "student_id, placement_drive_attendance!placement_drive_attendance_registration_id_fkey(status)",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("drive_id", driveId)
    .eq("status", "REGISTERED")
    .limit(2000);
  if (campusId) {
    request = request.eq("campus_id", campusId);
  }
  const { data, error } = await request;
  if (error) {
    logger.error("Placement attendance summary failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  let present = 0;
  let absent = 0;
  let unmarked = 0;
  const markPresent: PlacementAttendanceSummary["markPresent"] = [];
  for (const row of data ?? []) {
    const nested = row.placement_drive_attendance as
      | { status?: string }
      | { status?: string }[]
      | null;
    const attendance = Array.isArray(nested) ? nested[0] : nested;
    const status = attendance?.status ? String(attendance.status) : null;
    if (status === "PRESENT") present += 1;
    else if (status === "ABSENT") {
      absent += 1;
      markPresent.push({ studentId: String(row.student_id), needsReason: true });
    } else {
      unmarked += 1;
      markPresent.push({ studentId: String(row.student_id), needsReason: false });
    }
  }
  return {
    participating: (data ?? []).length,
    present,
    absent,
    unmarked,
    markPresent,
  };
}

export async function getStudentPlacementAttendance(driveId: string) {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanViewOwnPlacementAttendance(session.roles);
  assertUuid(driveId, "Drive was not found.");
  const supabase = await createAuthenticatedServerClient();
  const profile = await loadStudentProfile(supabase, session.user.id);
  if (!profile) {
    return null;
  }
  const identityId = await currentPlacementJourneyIdentityId(supabase, String(profile.id));
  const { data, error } = await supabase
    .from("placement_drive_attendance")
    .select("*")
    .eq("drive_id", driveId)
    .eq("student_id", identityId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Placement attendance self lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data ? mapAttendance(data as Record<string, unknown>) : null;
}

export async function listStudentPlacementAttendance() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanViewOwnPlacementAttendance(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const profile = await loadStudentProfile(supabase, session.user.id);
  if (!profile) {
    return [] as PlacementDriveAttendance[];
  }
  const identityId = await currentPlacementJourneyIdentityId(supabase, String(profile.id));
  const { data, error } = await supabase
    .from("placement_drive_attendance")
    .select("*")
    .eq("student_id", identityId)
    .eq("institution_id", session.user.institution_id)
    .order("marked_at", { ascending: false });
  if (error) {
    logger.error("Placement attendance self list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => mapAttendance(row as Record<string, unknown>));
}
