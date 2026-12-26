import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
  type ModuleRoleAssignment,
  type RoleCode,
} from "@/types/roles";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type TransferStudentCampusInput = {
  studentProfileId: string;
  toCampusId: string;
  effectiveOn: string;
  reason: string;
  note?: string | null;
};

export type StudentCampusTransfer = {
  id: string;
  studentProfileId: string;
  fromCampusId: string;
  toCampusId: string;
  effectiveOn: string;
  status: "READY_FOR_ALLOCATION";
};

export type CompletedStudentCampusTransfer = {
  id: string;
  studentProfileId: string;
  fromCampusId: string;
  toCampusId: string;
  effectiveOn: string;
  status: "COMPLETED";
  completedAt: string;
};

export type CampusTransferHistoryRow = {
  id: string;
  fromCampusId: string;
  fromCampusCode: string;
  fromCampusName: string;
  toCampusId: string;
  toCampusCode: string;
  toCampusName: string;
  effectiveOn: string;
  reason: string;
  status: "READY_FOR_ALLOCATION" | "COMPLETED" | "CANCELLED";
  initiatedByName: string;
  completedAt: string | null;
};

export type CampusTransferQueueStatus = "READY_FOR_ALLOCATION" | "COMPLETED";

export type ReadyCampusTransferRow = {
  id: string;
  studentProfileId: string;
  studentName: string;
  registerNumber: string;
  programmeName: string;
  fromCampusName: string;
  toCampusName: string;
  effectiveOn: string;
  reason: string;
  status: CampusTransferQueueStatus;
};

export type CompleteStudentCampusTransferInput = {
  transferId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  houseId: string;
};

/**
 * App-layer role gate. Campus isolation stays in transfer_student_campus.
 * Faculty, students, and Placement Coordinators are not initiators.
 */
export function sessionMayInitiateCampusTransfer(session: {
  roles: RoleCode[];
  moduleRoles: ModuleRoleAssignment[];
}): boolean {
  if (isGlobalSuperAdminRole(session.roles)) return true;
  return (
    hasModuleAdminFor(session.moduleRoles, "ACADEMICS") ||
    hasModuleAdminFor(session.moduleRoles, "ADMISSIONS")
  );
}

/** Academics student page. Admissions-only admins use the Admissions screen. */
export function sessionMayInitiateAcademicCampusTransfer(session: {
  roles: RoleCode[];
  moduleRoles: ModuleRoleAssignment[];
}): boolean {
  if (isGlobalSuperAdminRole(session.roles)) return true;
  return hasModuleAdminFor(session.moduleRoles, "ACADEMICS");
}

/** Admissions confirmation page. Academics-only admins use the Academics screen. */
export function sessionMayInitiateAdmissionsCampusTransfer(session: {
  roles: RoleCode[];
  moduleRoles: ModuleRoleAssignment[];
}): boolean {
  if (isGlobalSuperAdminRole(session.roles)) return true;
  return hasModuleAdminFor(session.moduleRoles, "ADMISSIONS");
}

/** Target allocation. Admissions-only and Placement cannot complete. */
export function sessionMayCompleteCampusTransfer(session: {
  roles: RoleCode[];
  moduleRoles: ModuleRoleAssignment[];
}): boolean {
  if (isGlobalSuperAdminRole(session.roles)) return true;
  return hasModuleAdminFor(session.moduleRoles, "ACADEMICS");
}

function rejectClientCampusFields(input: object) {
  const raw = input as Record<string, unknown>;
  const blocked = [
    "fromCampusId",
    "from_campus_id",
    "institutionId",
    "institution_id",
    "sectionId",
    "section_id",
    "houseId",
    "house_id",
    "currentCampusId",
    "current_campus_id",
  ];
  if (blocked.some((key) => raw[key] != null && raw[key] !== "")) {
    throw new AppError("FORBIDDEN", "Campus transfer derives the source campus on the server.");
  }
}

function rejectCompletionClientFields(input: object) {
  const raw = input as Record<string, unknown>;
  const blocked = [
    "studentProfileId",
    "student_profile_id",
    "fromCampusId",
    "from_campus_id",
    "toCampusId",
    "to_campus_id",
    "campusId",
    "campus_id",
    "institutionId",
    "institution_id",
    "currentCampusId",
    "current_campus_id",
    "mentorId",
    "mentor_id",
    "classTeacherId",
    "class_teacher_id",
    "facultyUserId",
    "faculty_user_id",
  ];
  if (blocked.some((key) => raw[key] != null && raw[key] !== "")) {
    throw new AppError("FORBIDDEN", "Campus allocation is derived from the transfer.");
  }
}

function mapRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("FORBIDDEN") || message.includes("CAMPUS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You cannot transfer this student.");
  }
  if (message.includes("STUDENT_NOT_FOUND") || message.includes("CAMPUS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Student was not found.");
  }
  if (message.includes("SAME_CAMPUS")) {
    throw new AppError("VALIDATION_ERROR", "Choose a different campus.");
  }
  if (message.includes("CAMPUS_INACTIVE")) {
    throw new AppError("VALIDATION_ERROR", "That campus is inactive.");
  }
  if (message.includes("TRANSFER_ALREADY_OPEN")) {
    throw new AppError("CONFLICT", "This student already has an open campus transfer.");
  }
  if (message.includes("CAMPUS_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "This student has no current campus.");
  }
  if (message.includes("EFFECTIVE_DATE_REQUIRED") || message.includes("EFFECTIVE_DATE_INVALID")) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid effective date.");
  }
  if (message.includes("TRANSFER_REASON_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A transfer reason is required.");
  }
  if (
    message.includes("SECTION_CAMPUS_MISMATCH") ||
    message.includes("HOUSE_CAMPUS_MISMATCH") ||
    message.includes("BATCH_CAMPUS_MISMATCH")
  ) {
    throw new AppError("FORBIDDEN", "Choose a batch, section, and house on the destination campus.");
  }
  if (message.includes("CAMPUS_MISMATCH") || message.includes("CAMPUS_TRANSFER_REQUIRED")) {
    throw new AppError("CONFLICT", "The student campus changed before the transfer completed.");
  }
  if (message.includes("TRANSFER_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Campus transfer was not found.");
  }
  if (message.includes("TRANSFER_NOT_READY")) {
    throw new AppError("CONFLICT", "This campus transfer is not waiting for allocation.");
  }
  if (message.includes("PROGRAMME_INCOMPATIBLE") || message.includes("HIERARCHY_INVALID")) {
    throw new AppError("VALIDATION_ERROR", "That academic allocation does not match this student.");
  }
  if (message.includes("ENROLMENT_ALREADY_ACTIVE") || message.includes("HOUSE_ALREADY_ACTIVE")) {
    throw new AppError("CONFLICT", "This student already has an active allocation.");
  }
  logger.error("Student campus transfer failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

export async function transferStudentCampus(
  input: TransferStudentCampusInput,
): Promise<StudentCampusTransfer> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  rejectClientCampusFields(input);
  const session = await requireActiveUser();
  if (!sessionMayInitiateCampusTransfer(session)) {
    throw new AppError("FORBIDDEN", "You cannot transfer this student.");
  }

  const studentProfileId = input.studentProfileId?.trim() ?? "";
  const toCampusId = input.toCampusId?.trim() ?? "";
  const effectiveOn = input.effectiveOn?.trim() ?? "";
  const reason = input.reason?.trim() ?? "";
  if (!UUID.test(studentProfileId) || !UUID.test(toCampusId)) {
    throw new AppError("VALIDATION_ERROR", "Student and target campus are required.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveOn)) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid effective date.");
  }
  if (!reason) {
    throw new AppError("VALIDATION_ERROR", "A transfer reason is required.");
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("transfer_student_campus", {
    p_student_profile_id: studentProfileId,
    p_to_campus_id: toCampusId,
    p_effective_on: effectiveOn,
    p_reason: reason,
    p_note: input.note?.trim() ? input.note.trim() : null,
  });
  if (error) mapRpcError(error);
  const row = (Array.isArray(data) ? data[0] : data) as {
    id?: string;
    student_profile_id?: string;
    from_campus_id?: string;
    to_campus_id?: string;
    effective_on?: string;
    status?: string;
  } | null;
  if (
    !row?.id ||
    row.student_profile_id !== studentProfileId ||
    row.to_campus_id !== toCampusId ||
    row.status !== "READY_FOR_ALLOCATION"
  ) {
    throw new AppError("INTERNAL_ERROR", "Campus transfer did not complete.");
  }
  return {
    id: row.id,
    studentProfileId: row.student_profile_id,
    fromCampusId: String(row.from_campus_id),
    toCampusId: row.to_campus_id,
    effectiveOn: String(row.effective_on),
    status: "READY_FOR_ALLOCATION",
  };
}

export async function listTransferTargetCampuses(currentCampusId: string) {
  const session = await requireActiveUser();
  if (!sessionMayInitiateCampusTransfer(session)) {
    throw new AppError("FORBIDDEN", "You cannot transfer this student.");
  }
  const { listActiveCampuses } = await import("@/server/services/campuses/access");
  const campuses = await listActiveCampuses();
  return campuses.filter((campus) => campus.id !== currentCampusId && campus.status === "ACTIVE");
}

export async function listStudentCampusTransferHistory(
  studentProfileId: string,
): Promise<CampusTransferHistoryRow[]> {
  const session = await requireActiveUser();
  if (!sessionMayInitiateCampusTransfer(session) && !sessionMayCompleteCampusTransfer(session)) {
    return [];
  }
  if (!UUID.test(studentProfileId)) return [];
  const supabase = await createAuthenticatedServerClient();
  // Query RLS-enforced table directly rather than list_student_campus_transfer_history RPC,
  // whose Nov 2026 isolation patch referenced nonexistent transfer.scope_id (42703).
  const { data, error } = await supabase
    .from("student_campus_transfers")
    .select(
      "id, from_campus_id, to_campus_id, effective_on, reason, status, completed_at, created_at, from_campus:campuses!student_campus_transfers_from_campus_id_fkey(code, name), to_campus:campuses!student_campus_transfers_to_campus_id_fkey(code, name), initiator:users!student_campus_transfers_initiated_by_fkey(full_name)",
    )
    .eq("student_profile_id", studentProfileId)
    .order("created_at", { ascending: false });
  if (error) {
    logger.error("Campus transfer history failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const record = row as Record<string, unknown>;
    const status = String(record.status ?? "");
    const fromCampusRaw = record.from_campus as
      | { code?: string | null; name?: string | null }
      | Array<{ code?: string | null; name?: string | null }>
      | null
      | undefined;
    const toCampusRaw = record.to_campus as
      | { code?: string | null; name?: string | null }
      | Array<{ code?: string | null; name?: string | null }>
      | null
      | undefined;
    const initiatorRaw = record.initiator as
      | { full_name?: string | null }
      | Array<{ full_name?: string | null }>
      | null
      | undefined;
    const fromCampus = Array.isArray(fromCampusRaw) ? fromCampusRaw[0] : fromCampusRaw;
    const toCampus = Array.isArray(toCampusRaw) ? toCampusRaw[0] : toCampusRaw;
    const initiator = Array.isArray(initiatorRaw) ? initiatorRaw[0] : initiatorRaw;
    return {
      id: String(record.id),
      fromCampusId: String(record.from_campus_id),
      fromCampusCode: String(fromCampus?.code ?? ""),
      fromCampusName: String(fromCampus?.name ?? ""),
      toCampusId: String(record.to_campus_id),
      toCampusCode: String(toCampus?.code ?? ""),
      toCampusName: String(toCampus?.name ?? ""),
      effectiveOn: String(record.effective_on ?? ""),
      reason: String(record.reason ?? ""),
      status:
        status === "COMPLETED" || status === "CANCELLED" ? status : "READY_FOR_ALLOCATION",
      initiatedByName: String(initiator?.full_name ?? ""),
      completedAt: record.completed_at == null ? null : String(record.completed_at),
    };
  });
}

export async function listReadyCampusTransfers(): Promise<ReadyCampusTransferRow[]> {
  const session = await requireActiveUser();
  if (!sessionMayCompleteCampusTransfer(session)) {
    throw new AppError("FORBIDDEN", "You cannot allocate campus transfers.");
  }
  const { resolveActorCampusId } = await import("@/server/services/campuses/access");
  const campusId = await resolveActorCampusId();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_campus_transfers")
    .select(
      "id, student_profile_id, from_campus_id, to_campus_id, effective_on, reason, status, student_profiles!student_campus_transfers_student_profile_id_fkey(full_name, register_number), from_campus:campuses!student_campus_transfers_from_campus_id_fkey(name), to_campus:campuses!student_campus_transfers_to_campus_id_fkey(name)",
    )
    .eq("to_campus_id", campusId)
    .in("status", ["READY_FOR_ALLOCATION", "COMPLETED"])
    .order("created_at", { ascending: false });
  if (error) {
    logger.error("Campus transfer queue failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const transfers = data ?? [];
  const studentIds = transfers.map((row) => String(row.student_profile_id));
  const programmeByStudent = new Map<string, string>();
  if (studentIds.length > 0) {
    const { data: enrolments } = await supabase
      .from("student_academic_enrolments")
      .select("student_profile_id, status, updated_at, programmes!student_academic_enrolments_programme_id_fkey(name)")
      .in("student_profile_id", studentIds)
      .in("status", ["ACTIVE", "CLOSED"])
      .order("updated_at", { ascending: false });
    for (const enrolment of enrolments ?? []) {
      const studentId = String(enrolment.student_profile_id);
      if (programmeByStudent.has(studentId) && enrolment.status !== "ACTIVE") continue;
      if (enrolment.status !== "ACTIVE" && enrolment.status !== "CLOSED") continue;
      const programme = enrolment.programmes as { name?: string } | { name?: string }[] | null;
      const name = Array.isArray(programme) ? programme[0]?.name : programme?.name;
      programmeByStudent.set(studentId, name ?? "");
    }
  }
  return transfers.map((row) => {
    const student = row.student_profiles as
      | { full_name?: string; register_number?: string }
      | { full_name?: string; register_number?: string }[]
      | null;
    const studentRow = Array.isArray(student) ? student[0] : student;
    const fromCampus = row.from_campus as { name?: string } | { name?: string }[] | null;
    const toCampus = row.to_campus as { name?: string } | { name?: string }[] | null;
    const studentId = String(row.student_profile_id);
    const status: CampusTransferQueueStatus =
      row.status === "COMPLETED" ? "COMPLETED" : "READY_FOR_ALLOCATION";
    return {
      id: String(row.id),
      studentProfileId: studentId,
      studentName: String(studentRow?.full_name ?? ""),
      registerNumber: String(studentRow?.register_number ?? ""),
      programmeName: programmeByStudent.get(studentId) ?? "",
      fromCampusName: String((Array.isArray(fromCampus) ? fromCampus[0]?.name : fromCampus?.name) ?? ""),
      toCampusName: String((Array.isArray(toCampus) ? toCampus[0]?.name : toCampus?.name) ?? ""),
      effectiveOn: String(row.effective_on),
      reason: String(row.reason ?? ""),
      status,
    };
  }).sort((left, right) => {
    if (left.status === right.status) return 0;
    return left.status === "READY_FOR_ALLOCATION" ? -1 : 1;
  });
}

export async function completeStudentCampusTransfer(
  input: CompleteStudentCampusTransferInput,
): Promise<CompletedStudentCampusTransfer> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  rejectCompletionClientFields(input);
  const session = await requireActiveUser();
  if (!sessionMayCompleteCampusTransfer(session)) {
    throw new AppError("FORBIDDEN", "You cannot allocate this student.");
  }
  const transferId = input.transferId?.trim() ?? "";
  const batchId = input.batchId?.trim() ?? "";
  const semesterId = input.semesterId?.trim() ?? "";
  const sectionId = input.sectionId?.trim() ?? "";
  const houseId = input.houseId?.trim() ?? "";
  if (![transferId, batchId, semesterId, sectionId, houseId].every((value) => UUID.test(value))) {
    throw new AppError("VALIDATION_ERROR", "Batch, semester, section, and house are required.");
  }

  const { resolveActorCampusId } = await import("@/server/services/campuses/access");
  const campusId = await resolveActorCampusId();
  const supabase = await createAuthenticatedServerClient();
  const { data: transfer, error: transferError } = await supabase
    .from("student_campus_transfers")
    .select("id, to_campus_id, status")
    .eq("id", transferId)
    .maybeSingle();
  if (transferError) {
    logger.error("Campus transfer lookup failed", { code: transferError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!transfer) {
    throw new AppError("NOT_FOUND", "Campus transfer was not found.");
  }
  if (transfer.to_campus_id !== campusId) {
    throw new AppError("FORBIDDEN", "You cannot allocate this student.");
  }

  const { data, error } = await supabase.rpc("complete_student_campus_transfer", {
    p_transfer_id: transferId,
    p_batch_id: batchId,
    p_semester_id: semesterId,
    p_section_id: sectionId,
    p_house_id: houseId,
  });
  if (error) mapRpcError(error);
  const row = (Array.isArray(data) ? data[0] : data) as {
    id?: string;
    student_profile_id?: string;
    from_campus_id?: string;
    to_campus_id?: string;
    effective_on?: string;
    status?: string;
    completed_at?: string;
  } | null;
  if (!row?.id || row.status !== "COMPLETED" || row.to_campus_id !== campusId) {
    throw new AppError("INTERNAL_ERROR", "Campus allocation did not complete.");
  }
  return {
    id: row.id,
    studentProfileId: String(row.student_profile_id),
    fromCampusId: String(row.from_campus_id),
    toCampusId: String(row.to_campus_id),
    effectiveOn: String(row.effective_on),
    status: "COMPLETED",
    completedAt: String(row.completed_at ?? ""),
  };
}
