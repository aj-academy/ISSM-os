import "server-only";

import { admissionNumberToRegisterNumber } from "@/lib/admissions/student-identity-match";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { provisionAuthUser } from "@/server/services/user-provisioning/provision";
import type {
  AcademicsAdmissionHandoverDetail,
  AcademicsAdmissionHandoverListItem,
  AcademicsAdmissionHandoverListResult,
  AcademicsHandoverWorkspaceStatus,
} from "@/types/academics-admission-handover";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function mapRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("ACADEMICS_FORBIDDEN") || message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ACADEMICS_NOT_FOUND") || message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Handover record was not found.");
  }
  if (message.includes("ACADEMICS_VALIDATION") || message.includes("ADMISSIONS_VALIDATION")) {
    const cleaned = message
      .replace(/^ACADEMICS_VALIDATION:\s*/i, "")
      .replace(/^ADMISSIONS_VALIDATION:\s*/i, "")
      .replace(/^.*VALIDATION:\s*/i, "");
    throw new AppError(
      "VALIDATION_ERROR",
      cleaned || "This handover cannot be activated yet.",
    );
  }
  logger.error("Academics admissions handover RPC failed", {
    code: error?.code ?? "UNKNOWN",
  });
  throw new AppError("INTERNAL_ERROR");
}

function asWorkspaceStatus(value: unknown): AcademicsHandoverWorkspaceStatus {
  const raw = String(value ?? "");
  if (
    raw === "AWAITING_SETUP" ||
    raw === "READY" ||
    raw === "ACTIVATED" ||
    raw === "EXCEPTIONS"
  ) {
    return raw;
  }
  return "EXCEPTIONS";
}

function mapListRow(row: Record<string, unknown>): AcademicsAdmissionHandoverListItem {
  return {
    confirmationId: String(row.confirmation_id),
    handoverId: row.handover_id ? String(row.handover_id) : null,
    studentName: String(row.student_name ?? ""),
    admissionNumber: String(row.admission_number ?? ""),
    applicationNumber: String(row.application_number ?? ""),
    email: String(row.email ?? ""),
    mobile: row.mobile ? String(row.mobile) : null,
    programmeId: row.programme_id ? String(row.programme_id) : null,
    programmeName: String(row.programme_name ?? ""),
    admissionDate: row.admission_date ? String(row.admission_date) : null,
    admissionStatus: String(row.admission_status ?? ""),
    handoverStatus: row.handover_status ? String(row.handover_status) : null,
    workspaceStatus: asWorkspaceStatus(row.workspace_status),
    mappingPresent: Boolean(row.mapping_present),
    academicYearLabel: row.academic_year_label ? String(row.academic_year_label) : null,
    semesterName: row.semester_name ? String(row.semester_name) : null,
    sectionName: row.section_name ? String(row.section_name) : null,
    specializationName: row.specialization_name ? String(row.specialization_name) : null,
    studentProfileId: row.student_profile_id ? String(row.student_profile_id) : null,
    failureCode: row.failure_code ? String(row.failure_code) : null,
    failureReason: row.failure_reason ? String(row.failure_reason) : null,
    lastAttemptAt: row.last_attempt_at ? String(row.last_attempt_at) : null,
    readinessSummary: String(row.readiness_summary ?? ""),
  };
}

export async function listAcademicsAdmissionsHandovers(input: {
  workspaceStatus?: AcademicsHandoverWorkspaceStatus | null;
  search?: string;
  programmeId?: string | null;
  confirmedFrom?: string | null;
  confirmedTo?: string | null;
  page?: number;
  pageSize?: number;
}): Promise<AcademicsAdmissionHandoverListResult> {
  requireConfigured();
  await requireAcademicAdmin();
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 20));
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("academics_list_admission_handovers", {
    p_workspace_status: input.workspaceStatus ?? null,
    p_search: input.search?.trim() || null,
    p_programme_id: input.programmeId || null,
    p_confirmed_from: input.confirmedFrom || null,
    p_confirmed_to: input.confirmedTo || null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  if (error) mapRpcError(error);
  const rows = (data ?? []) as Record<string, unknown>[];
  const total = rows.length > 0 ? Number(rows[0].total_count ?? 0) : 0;
  return {
    items: rows.map(mapListRow),
    total,
    page,
    pageSize,
  };
}

export async function getAcademicsAdmissionsHandover(
  confirmationId: string,
): Promise<AcademicsAdmissionHandoverDetail> {
  requireConfigured();
  await requireAcademicAdmin();
  if (!confirmationId) {
    throw new AppError("VALIDATION_ERROR", "Confirmation is required.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("academics_get_admission_handover", {
    p_confirmation_id: confirmationId,
  });
  if (error) mapRpcError(error);
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!row) {
    throw new AppError("NOT_FOUND", "Handover record was not found.");
  }
  return {
    ...mapListRow(row),
    linkedUserId: row.linked_user_id ? String(row.linked_user_id) : null,
    resolvedUserId: row.resolved_user_id ? String(row.resolved_user_id) : null,
    registerNumberPreview: row.register_number_preview
      ? String(row.register_number_preview)
      : null,
    canActivate: Boolean(row.can_activate),
    mappingNote: String(row.mapping_note ?? ""),
  };
}

export async function activateAdmissionsStudentForAcademics(input: {
  confirmationId: string;
}): Promise<{
  studentProfileId: string;
  handoverId: string;
  alreadyCompleted: boolean;
}> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const detail = await getAcademicsAdmissionsHandover(input.confirmationId);

  if (detail.workspaceStatus === "ACTIVATED" && detail.studentProfileId) {
    return {
      studentProfileId: detail.studentProfileId,
      handoverId: detail.handoverId ?? "",
      alreadyCompleted: true,
    };
  }

  if (detail.workspaceStatus === "AWAITING_SETUP") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Admissions academic mapping is required before activation.",
    );
  }
  const trustedUserId = detail.resolvedUserId ?? detail.linkedUserId;
  if (!trustedUserId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Admissions identity resolution is required before activation.",
    );
  }
  if (detail.workspaceStatus === "EXCEPTIONS" || !detail.canActivate) {
    throw new AppError(
      "VALIDATION_ERROR",
      detail.failureCode?.startsWith("IDENTITY_")
        ? "Student identity requires Admissions review."
        : "Handover requires Admissions review before activation.",
    );
  }

  const registerNumber =
    detail.registerNumberPreview ||
    admissionNumberToRegisterNumber(detail.admissionNumber);

  const provisioned = await provisionAuthUser({
    email: detail.email,
    fullName: detail.studentName,
    institutionId: session.user.institution_id,
    role: "STUDENT",
    actorUserId: session.user.id,
    existingUserId: trustedUserId,
  });

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(
    "academics_finalize_admission_student_handover",
    {
      p_confirmation_id: input.confirmationId,
      p_user_id: provisioned.id,
      p_register_number: registerNumber,
    },
  );
  if (error) mapRpcError(error);
  const row = (Array.isArray(data) ? data[0] : data) as {
    id?: string;
    student_profile_id?: string;
    status?: string;
  } | null;
  if (!row?.student_profile_id || !row.id) {
    throw new AppError("INTERNAL_ERROR", "Activation did not complete.");
  }
  return {
    studentProfileId: String(row.student_profile_id),
    handoverId: String(row.id),
    alreadyCompleted: false,
  };
}
