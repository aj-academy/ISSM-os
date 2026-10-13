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
  if (message.includes("CAMPUS_MISMATCH") || message.includes("CAMPUS_TRANSFER_REQUIRED")) {
    throw new AppError("CONFLICT", "The student campus changed before the transfer completed.");
  }
  logger.error("Student campus transfer failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

export async function transferStudentCampus(
  input: TransferStudentCampusInput,
): Promise<StudentCampusTransfer> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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
