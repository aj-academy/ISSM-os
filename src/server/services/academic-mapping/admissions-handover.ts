import "server-only";

import {
  admissionNumberToRegisterNumber,
  decideIdentityResolution,
  normalizeIdentityEmail,
  phonesMatch,
  type IdentityCandidate,
} from "@/lib/admissions/student-identity-match";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  academicsEditConfirmedAwardingUniversitySchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { assertExpectedSoftDeskCampusScope } from "@/server/academics/assert-soft-desk-campus-scope";
import { writeAuditLog } from "@/server/audit/write-audit";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { provisionAuthUser } from "@/server/services/user-provisioning/provision";
import type { RoleCode } from "@/types/roles";
import type {
  AcademicsAdmissionHandoverActivateInput,
  AcademicsAdmissionHandoverDetail,
  AcademicsAdmissionHandoverListItem,
  AcademicsAdmissionHandoverListResult,
  AcademicsHandoverHouseOption,
  AcademicsHandoverWorkspaceStatus,
} from "@/types/academics-admission-handover";

/**
 * House assignment runs inside academics_finalize_admission_student_handover.
 * Do not call assign_student_academic_house after finalize.
 */
export const ADMISSION_HANDOVER_HOUSE_ASSIGN_ON_ACTIVATE = true;

type ServerClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
type Row = Record<string, unknown>;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function mapRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (
    message.includes("CAMPUS_MISMATCH") ||
    message.includes("CAMPUS_FORBIDDEN") ||
    message.includes("CAMPUS_REQUIRED") ||
    message.includes("CAMPUS_NOT_FOUND") ||
    message.includes("ACADEMICS_NOT_FOUND") ||
    message.includes("ADMISSIONS_NOT_FOUND")
  ) {
    throw new AppError("NOT_FOUND", "Handover record was not found.");
  }
  if (
    message.includes("Cross-scope modification is forbidden") ||
    message.includes("Cross-scope deletion is forbidden") ||
    message.includes("TEST actors must write within their own private TEST scope") ||
    message.includes("TEST actors cannot modify unclassified institutional records")
  ) {
    throw new AppError(
      "FORBIDDEN",
      "This confirmation is outside the Academics actor operational scope. Align TEST scope ownership for the confirmation chain, or activate with an actor that can see that scope. The Auth invitation was not rolled back — retry Enrol & Activate after scope alignment without expecting a new invite.",
      { fieldErrors: { failureCode: "OPERATIONAL_SCOPE_FORBIDDEN" } },
    );
  }
  if (message.includes("ACADEMICS_FORBIDDEN") || message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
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
  const detail = message.trim();
  throw new AppError(
    "INTERNAL_ERROR",
    detail
      ? `Confirmed intake could not be loaded (${error?.code ?? "error"}): ${detail.slice(0, 240)}`
      : undefined,
  );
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

function textOrNull(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

function awardingUniversityName(row: Row): string | null {
  return textOrNull(row.awarding_university_name ?? row.snapshot_awarding_university_name);
}

function mapListRow(row: Row, campusName: string | null): AcademicsAdmissionHandoverListItem {
  const campusId = textOrNull(row.campus_id);
  const workspaceStatus = asWorkspaceStatus(row.workspace_status);
  const universityName = awardingUniversityName(row);
  return {
    confirmationId: String(row.confirmation_id),
    handoverId: textOrNull(row.handover_id),
    studentName: String(row.student_name ?? ""),
    admissionNumber: String(row.admission_number ?? ""),
    applicationNumber: String(row.application_number ?? ""),
    email: String(row.email ?? ""),
    mobile: textOrNull(row.mobile),
    programmeId: textOrNull(row.programme_id),
    programmeName: String(row.programme_name ?? ""),
    admissionDate: textOrNull(row.admission_date),
    admissionStatus: String(row.admission_status ?? ""),
    handoverStatus: textOrNull(row.handover_status),
    workspaceStatus,
    mappingPresent: Boolean(row.mapping_present),
    academicYearLabel: textOrNull(row.academic_year_label),
    semesterName: textOrNull(row.semester_name),
    sectionName: textOrNull(row.section_name),
    specializationName: textOrNull(row.specialization_name),
    studentProfileId: textOrNull(row.student_profile_id),
    failureCode: textOrNull(row.failure_code),
    failureReason: textOrNull(row.failure_reason),
    lastAttemptAt: textOrNull(row.last_attempt_at),
    readinessSummary:
      !universityName && workspaceStatus !== "ACTIVATED" && workspaceStatus !== "EXCEPTIONS"
        ? "University is not set"
        : String(row.readiness_summary ?? ""),
    campusId,
    campusName: textOrNull(row.campus_name) ?? campusName,
    awardingUniversityName: universityName,
  };
}

/** Trusted Admissions identity already stored on the confirmation. Caller-supplied ids are never the source. */
export function trustedAdmissionUserId(detail: {
  resolvedUserId: string | null;
  handoverUserId: string | null;
  linkedUserId: string | null;
}): string | null {
  return detail.resolvedUserId ?? detail.handoverUserId ?? detail.linkedUserId;
}

function identityReviewCode(status: string): string {
  if (status === "AMBIGUOUS") return "IDENTITY_AMBIGUOUS";
  if (status === "CROSS_INSTITUTION") return "IDENTITY_CROSS_INSTITUTION";
  return "IDENTITY_CONFLICT";
}

function identityReviewMessage(status: string): string {
  if (status === "AMBIGUOUS") {
    return "Multiple users match this applicant. Admissions review is required.";
  }
  if (status === "CROSS_INSTITUTION") {
    return "Matched user belongs to another institution.";
  }
  return "Applicant identity conflicts with an existing user.";
}

async function resolveUnlinkedStudentIdentity(input: {
  institutionId: string;
  email: string;
  mobile: string | null;
  linkedUserId: string | null;
}): Promise<string | null> {
  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Staff invitations are temporarily unavailable. Try again later or contact your administrator.",
    );
  }
  const supabase = createServiceRoleClient();
  const email = normalizeIdentityEmail(input.email);
  const mobile = input.mobile?.trim() ?? "";
  let linkedUser: {
    id: string;
    institutionId: string;
    email: string;
    status: string;
  } | null = null;

  if (input.linkedUserId) {
    const { data, error } = await supabase
      .from("users")
      .select("id, institution_id, email, status")
      .eq("id", input.linkedUserId)
      .maybeSingle();
    if (error) throw new AppError("INTERNAL_ERROR");
    if (data) {
      linkedUser = {
        id: String(data.id),
        institutionId: String(data.institution_id),
        email: String(data.email ?? ""),
        status: String(data.status ?? ""),
      };
    }
  }

  const candidates: IdentityCandidate[] = [];
  if (email) {
    const { data, error } = await supabase
      .from("users")
      .select("id, institution_id, email, phone, status")
      .eq("institution_id", input.institutionId)
      .ilike("email", email);
    if (error) throw new AppError("INTERNAL_ERROR");
    for (const row of data ?? []) {
      if (normalizeIdentityEmail(String(row.email ?? "")) !== email) continue;
      candidates.push({
        userId: String(row.id),
        email: String(row.email ?? ""),
        phone: (row.phone as string | null) ?? null,
        institutionId: String(row.institution_id),
        status: String(row.status ?? ""),
        matchedByEmail: true,
        matchedByPhone: phonesMatch(row.phone as string | null, mobile),
      });
    }
  }
  if (mobile) {
    const { data, error } = await supabase
      .from("users")
      .select("id, institution_id, email, phone, status")
      .eq("institution_id", input.institutionId)
      .not("phone", "is", null);
    if (error) throw new AppError("INTERNAL_ERROR");
    for (const row of data ?? []) {
      if (!phonesMatch(row.phone as string | null, mobile)) continue;
      const existing = candidates.find((candidate) => candidate.userId === row.id);
      if (existing) {
        existing.matchedByPhone = true;
        continue;
      }
      candidates.push({
        userId: String(row.id),
        email: String(row.email ?? ""),
        phone: (row.phone as string | null) ?? null,
        institutionId: String(row.institution_id),
        status: String(row.status ?? ""),
        matchedByEmail: false,
        matchedByPhone: true,
      });
    }
  }

  const resolution = decideIdentityResolution({
    linkedUserId: input.linkedUserId,
    linkedUser,
    applicantInstitutionId: input.institutionId,
    applicantEmail: email,
    candidates,
  });
  if (resolution.status === "NEW_USER_REQUIRED") return null;
  if (resolution.status === "LINKED" || resolution.status === "UNIQUE_MATCH") {
    if (!resolution.userId) {
      throw new AppError("VALIDATION_ERROR", identityReviewMessage("CONFLICT"), {
        fieldErrors: { failureCode: "IDENTITY_CONFLICT" },
      });
    }
    const matched = candidates.find((candidate) => candidate.userId === resolution.userId);
    const status = matched?.status ?? linkedUser?.status;
    if (status && status !== "ACTIVE") {
      throw new AppError("VALIDATION_ERROR", "The matched student account is not active.", {
        fieldErrors: { failureCode: "IDENTITY_CONFLICT" },
      });
    }
    return resolution.userId;
  }
  throw new AppError("VALIDATION_ERROR", identityReviewMessage(resolution.status), {
    fieldErrors: { failureCode: identityReviewCode(resolution.status) },
  });
}

async function flagIdentityConflict(input: {
  confirmationId: string;
  campusId: string;
  failureCode: string;
  institutionId: string;
  actorUserId: string;
  actorRole: RoleCode | null;
}) {
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("academics_flag_admission_identity_conflict", {
    p_confirmation_id: input.confirmationId,
    p_campus_id: input.campusId,
    p_failure_code: input.failureCode,
  });
  if (error) {
    logger.error("Identity review flag failed", { code: error.code ?? "UNKNOWN" });
  }
  await writeAuditLog({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: "STUDENT_INTAKE_IDENTITY_CONFLICT",
    entityType: "ADMISSION_CONFIRMATION",
    entityId: input.confirmationId,
    after: { failure_code: input.failureCode },
    reason: input.failureCode,
  });
}

function rowsOf(data: unknown): Row[] {
  if (!Array.isArray(data)) return [];
  return data as Row[];
}

async function loadCampusName(supabase: ServerClient, campusId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("campuses")
    .select("id, name")
    .eq("id", campusId)
    .limit(1);
  if (error) {
    logger.error("Campus name lookup failed", { code: error.code });
    return null;
  }
  const row = rowsOf(data)[0];
  return row ? textOrNull(row.name) : null;
}

async function facultyNames(
  supabase: ServerClient,
  userIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase
    .from("faculty_profiles")
    .select("user_id, full_name")
    .in("user_id", ids);
  if (error) {
    logger.error("Faculty preview lookup failed", { code: error.code });
    return new Map();
  }
  const names = new Map<string, string>();
  for (const row of rowsOf(data)) {
    const userId = textOrNull(row.user_id);
    const name = textOrNull(row.full_name);
    if (userId && name) names.set(userId, name);
  }
  return names;
}

async function loadHouseOptions(
  supabase: ServerClient,
  campusId: string,
): Promise<AcademicsHandoverHouseOption[]> {
  const { data, error } = await supabase
    .from("academic_houses")
    .select("id, code, name, campus_id, status, display_order")
    .eq("campus_id", campusId)
    .eq("status", "ACTIVE")
    .order("display_order", { ascending: true });
  if (error) {
    logger.error("House option lookup failed", { code: error.code });
    return [];
  }
  const houses = rowsOf(data).filter((row) => textOrNull(row.campus_id) === campusId);
  const houseIds = houses
    .map((row) => textOrNull(row.id))
    .filter((id): id is string => Boolean(id));
  if (houseIds.length === 0) return [];

  const { data: mentorRows, error: mentorError } = await supabase
    .from("academic_house_mentor_assignments")
    .select("house_id, faculty_user_id, status")
    .in("house_id", houseIds)
    .eq("status", "ACTIVE");
  if (mentorError) {
    logger.error("House mentor preview lookup failed", { code: mentorError.code });
  }
  const mentorUserByHouse = new Map<string, string>();
  for (const row of rowsOf(mentorRows)) {
    const houseId = textOrNull(row.house_id);
    const facultyUserId = textOrNull(row.faculty_user_id);
    if (houseId && facultyUserId && houseIds.includes(houseId)) {
      mentorUserByHouse.set(houseId, facultyUserId);
    }
  }
  const names = await facultyNames(supabase, [...mentorUserByHouse.values()]);
  return houses.flatMap((row) => {
    const id = textOrNull(row.id);
    if (!id) return [];
    const mentorUserId = mentorUserByHouse.get(id) ?? null;
    return [
      {
        id,
        code: String(row.code ?? ""),
        name: String(row.name ?? ""),
        mentorName: mentorUserId ? (names.get(mentorUserId) ?? null) : null,
      },
    ];
  });
}

async function resolveMappingSectionId(
  supabase: ServerClient,
  campusId: string,
  row: Row,
): Promise<string | null> {
  const rpcSectionId = textOrNull(row.section_id ?? row.academic_section_id);
  if (rpcSectionId) {
    const { data, error } = await supabase
      .from("sections")
      .select("id, campus_id, name")
      .eq("id", rpcSectionId)
      .eq("campus_id", campusId)
      .limit(1);
    if (error) {
      logger.error("Section campus check failed", { code: error.code });
      return null;
    }
    const match = rowsOf(data).find((section) => textOrNull(section.campus_id) === campusId);
    return match ? textOrNull(match.id) : null;
  }

  const sectionName = textOrNull(row.section_name);
  if (!sectionName) return null;
  const { data, error } = await supabase
    .from("sections")
    .select("id, campus_id, name")
    .eq("campus_id", campusId)
    .eq("name", sectionName)
    .limit(2);
  if (error) {
    logger.error("Section lookup failed", { code: error.code });
    return null;
  }
  const matches = rowsOf(data).filter((section) => textOrNull(section.campus_id) === campusId);
  if (matches.length !== 1) return null;
  return textOrNull(matches[0]?.id);
}

async function loadClassTeacherName(
  supabase: ServerClient,
  sectionId: string | null,
): Promise<string | null> {
  if (!sectionId) return null;
  const { data, error } = await supabase
    .from("section_class_teacher_assignments")
    .select("faculty_user_id, section_id, status")
    .eq("section_id", sectionId)
    .eq("status", "ACTIVE")
    .limit(1);
  if (error) {
    logger.error("Class teacher preview lookup failed", { code: error.code });
    return null;
  }
  const facultyUserId = textOrNull(rowsOf(data)[0]?.faculty_user_id);
  if (!facultyUserId) return null;
  const names = await facultyNames(supabase, [facultyUserId]);
  return names.get(facultyUserId) ?? null;
}

async function sectionOnCampus(
  supabase: ServerClient,
  sectionId: string,
  campusId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("sections")
    .select("id, campus_id")
    .eq("id", sectionId)
    .eq("campus_id", campusId)
    .limit(1);
  if (error) {
    logger.error("Section campus verification failed", { code: error.code });
    return false;
  }
  return rowsOf(data).some(
    (row) => textOrNull(row.id) === sectionId && textOrNull(row.campus_id) === campusId,
  );
}

export async function listAcademicsAdmissionsHandovers(input: {
  workspaceStatus?: AcademicsHandoverWorkspaceStatus | null;
  search?: string;
  programmeId?: string | null;
  confirmedFrom?: string | null;
  confirmedTo?: string | null;
  page?: number;
  pageSize?: number;
  campusId?: string | null;
  expectedCampusId?: unknown;
}): Promise<AcademicsAdmissionHandoverListResult> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  if (input.expectedCampusId !== undefined && input.expectedCampusId !== null) {
    await assertExpectedSoftDeskCampusScope(session, input.expectedCampusId);
  }
  const actorCampusId = await resolveActorCampusId();
  void input.campusId;
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 20));
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("academics_list_admission_handovers", {
    p_campus_id: actorCampusId,
    p_workspace_status: input.workspaceStatus ?? null,
    p_search: input.search?.trim() || null,
    p_programme_id: input.programmeId || null,
    p_confirmed_from: input.confirmedFrom || null,
    p_confirmed_to: input.confirmedTo || null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  if (error) mapRpcError(error);
  const rows = rowsOf(data);
  const visible = rows.filter((row) => textOrNull(row.campus_id) === actorCampusId);
  const campusName = await loadCampusName(supabase, actorCampusId);
  const leaked = visible.length !== rows.length;
  const total = leaked
    ? visible.length
    : rows.length > 0
      ? Number(rows[0]?.total_count ?? 0)
      : 0;
  return {
    items: visible.map((row) => mapListRow(row, campusName)),
    total,
    page,
    pageSize,
  };
}

async function loadIntakeAllocation(
  supabase: ServerClient,
  input: { programmeId: string | null; campusId: string; universityName: string | null },
): Promise<AcademicsAdmissionHandoverDetail["allocation"]> {
  const empty = { batches: [], semesters: [], sections: [] };
  if (!input.programmeId || !input.universityName) return empty;
  const [batches, semesters, sections] = await Promise.all([
    supabase
      .from("batches")
      .select("id, name, programme_id, campus_id, status")
      .eq("programme_id", input.programmeId)
      .eq("campus_id", input.campusId)
      .eq("status", "ACTIVE")
      .order("name"),
    supabase
      .from("semesters")
      .select("id, name, programme_id, status")
      .eq("programme_id", input.programmeId)
      .eq("status", "ACTIVE")
      .order("name"),
    supabase
      .from("sections")
      .select("id, name, batch_id, semester_id, campus_id, status")
      .eq("campus_id", input.campusId)
      .eq("status", "ACTIVE")
      .order("name"),
  ]);
  if (batches.error || semesters.error || sections.error) {
    logger.error("Intake allocation lookup failed", {
      code: batches.error?.code ?? semesters.error?.code ?? sections.error?.code,
    });
    return empty;
  }
  const batchIds = new Set(
    rowsOf(batches.data)
      .filter((row) => textOrNull(row.programme_id) === input.programmeId)
      .filter((row) => textOrNull(row.campus_id) === input.campusId)
      .map((row) => textOrNull(row.id))
      .filter((id): id is string => Boolean(id)),
  );
  const semesterIds = new Set(
    rowsOf(semesters.data)
      .filter((row) => textOrNull(row.programme_id) === input.programmeId)
      .map((row) => textOrNull(row.id))
      .filter((id): id is string => Boolean(id)),
  );
  return {
    batches: rowsOf(batches.data)
      .filter((row) => batchIds.has(textOrNull(row.id) ?? ""))
      .map((row) => ({ id: String(row.id), label: String(row.name ?? "") })),
    semesters: rowsOf(semesters.data)
      .filter((row) => semesterIds.has(textOrNull(row.id) ?? ""))
      .map((row) => ({ id: String(row.id), label: String(row.name ?? "") })),
    sections: rowsOf(sections.data)
      .filter((row) => textOrNull(row.campus_id) === input.campusId)
      .filter((row) => batchIds.has(textOrNull(row.batch_id) ?? ""))
      .filter((row) => semesterIds.has(textOrNull(row.semester_id) ?? ""))
      .map((row) => ({
        id: String(row.id),
        label: String(row.name ?? ""),
        batchId: String(row.batch_id),
        semesterId: String(row.semester_id),
      })),
  };
}

export async function getAcademicsAdmissionsHandover(
  confirmationId: string,
  input?: { campusId?: string | null },
): Promise<AcademicsAdmissionHandoverDetail> {
  requireConfigured();
  await requireAcademicAdmin();
  if (!confirmationId) {
    throw new AppError("VALIDATION_ERROR", "Confirmation is required.");
  }
  const actorCampusId = await resolveActorCampusId();
  void input?.campusId;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("academics_get_admission_handover", {
    p_confirmation_id: confirmationId,
    p_campus_id: actorCampusId,
  });
  if (error) mapRpcError(error);
  const row = (Array.isArray(data) ? data[0] : data) as Row | null;
  if (!row || textOrNull(row.campus_id) !== actorCampusId) {
    throw new AppError("NOT_FOUND", "Handover record was not found.");
  }
  const campusName = await loadCampusName(supabase, actorCampusId);
  const listed = mapListRow(row, campusName);
  const sectionId = await resolveMappingSectionId(supabase, actorCampusId, row);
  const [houses, classTeacherName, allocation] = await Promise.all([
    loadHouseOptions(supabase, actorCampusId),
    loadClassTeacherName(supabase, sectionId),
    loadIntakeAllocation(supabase, {
      programmeId: listed.programmeId,
      campusId: actorCampusId,
      universityName: listed.awardingUniversityName,
    }),
  ]);
  return {
    ...listed,
    linkedUserId: textOrNull(row.linked_user_id),
    resolvedUserId: textOrNull(row.resolved_user_id),
    handoverUserId: textOrNull(row.handover_user_id),
    registerNumberPreview: textOrNull(row.register_number_preview),
    canActivate: Boolean(row.can_activate) && Boolean(listed.awardingUniversityName),
    mappingNote: String(row.mapping_note ?? ""),
    sectionId,
    houses,
    classTeacherName,
    allocation,
  };
}

export async function activateAdmissionsStudentForAcademics(
  input: AcademicsAdmissionHandoverActivateInput,
): Promise<{
  studentProfileId: string;
  handoverId: string;
  alreadyCompleted: boolean;
}> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const actorCampusId = await resolveActorCampusId();
  void input.campusId;
  const detail = await getAcademicsAdmissionsHandover(input.confirmationId);

  if (detail.campusId && detail.campusId !== actorCampusId) {
    throw new AppError("NOT_FOUND", "Handover record was not found.");
  }

  const trustedUserId = trustedAdmissionUserId(detail);
  const callerUserId = textOrNull(input.userId);
  if (callerUserId && callerUserId !== trustedUserId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Resolved student identity does not match Admissions.",
    );
  }

  const callerSectionId = textOrNull(input.sectionId);
  const batchId = textOrNull(input.batchId);
  const semesterId = textOrNull(input.semesterId);

  if (detail.workspaceStatus === "ACTIVATED" && detail.studentProfileId) {
    return {
      studentProfileId: detail.studentProfileId,
      handoverId: detail.handoverId ?? "",
      alreadyCompleted: true,
    };
  }

  if (detail.workspaceStatus === "EXCEPTIONS") {
    throw new AppError(
      "VALIDATION_ERROR",
      detail.admissionStatus !== "CONFIRMED"
        ? "Only a confirmed admission can be enrolled."
        : !detail.email?.trim()
          ? "Applicant email is required before activation."
          : detail.failureCode?.startsWith("IDENTITY_")
            ? "Student identity requires Admissions review."
            : detail.readinessSummary || "Handover requires Admissions review before activation.",
    );
  }

  if (!detail.email?.trim()) {
    throw new AppError("VALIDATION_ERROR", "Applicant email is required before activation.");
  }
  if (!detail.awardingUniversityName) {
    throw new AppError("VALIDATION_ERROR", "University is not set.");
  }
  if (!batchId || !semesterId || !callerSectionId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Select an academic batch, semester, and section.",
    );
  }

  const supabaseForSection = await createAuthenticatedServerClient();
  const onCampus = await sectionOnCampus(supabaseForSection, callerSectionId, actorCampusId);
  if (!onCampus || (detail.campusId != null && detail.campusId !== actorCampusId)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Section must belong to the confirmation campus.",
    );
  }

  const houseId = textOrNull(input.houseId);
  if (!houseId) {
    throw new AppError("VALIDATION_ERROR", "Select a house on this campus before activation.");
  }
  if (detail.houses.length > 0 && !detail.houses.some((house) => house.id === houseId)) {
    throw new AppError("VALIDATION_ERROR", "House must belong to the confirmation campus.");
  }

  const actorRole = (session.roles[0] ?? "MODULE_ADMIN") as RoleCode;
  let existingUserId = trustedUserId;
  if (!existingUserId) {
    try {
      existingUserId = await resolveUnlinkedStudentIdentity({
        institutionId: session.user.institution_id,
        email: detail.email,
        mobile: detail.mobile,
        linkedUserId: null,
      });
    } catch (error) {
      if (error instanceof AppError && error.fieldErrors?.failureCode) {
        await flagIdentityConflict({
          confirmationId: input.confirmationId,
          campusId: actorCampusId,
          failureCode: error.fieldErrors.failureCode,
          institutionId: session.user.institution_id,
          actorUserId: session.user.id,
          actorRole,
        });
      }
      throw error;
    }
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
    existingUserId,
    // Invite may already have succeeded before a later academic RPC failure.
    // Retries must reuse Auth identity and must not dispatch another email.
    // Harmless on first-time provision: no existing Auth row means initial invite still runs.
    reuseInvitedWithoutResend: true,
  });
  if (existingUserId && provisioned.id !== existingUserId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Resolved student identity does not match Admissions.",
    );
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc(
    "academics_finalize_admission_student_handover",
    {
      p_confirmation_id: input.confirmationId,
      p_user_id: provisioned.id,
      p_register_number: registerNumber,
      p_campus_id: actorCampusId,
      p_batch_id: batchId,
      p_semester_id: semesterId,
      p_section_id: callerSectionId,
      p_house_id: houseId,
    },
  );
  if (error) {
    try {
      await writeAuditLog({
        institutionId: session.user.institution_id,
        actorUserId: session.user.id,
        actorRole,
        action: "STUDENT_INTAKE_ENROLMENT_FAILED",
        entityType: "ADMISSION_CONFIRMATION",
        entityId: input.confirmationId,
        after: { user_id: provisioned.id, reused: provisioned.reused },
        reason: "Enrolment failed after identity provisioning. The auth user was kept for retry.",
      });
    } catch (auditError) {
      logger.error("Student intake audit failed", {
        code: auditError instanceof Error ? auditError.name : "AUDIT",
      });
    }
    mapRpcError(error);
  }
  const row = (Array.isArray(data) ? data[0] : data) as {
    id?: string;
    student_profile_id?: string;
    status?: string;
  } | null;
  if (!row?.student_profile_id || !row.id) {
    throw new AppError("INTERNAL_ERROR", "Activation did not complete.");
  }
  try {
    await writeAuditLog({
      institutionId: session.user.institution_id,
      actorUserId: session.user.id,
      actorRole,
      action: "STUDENT_INTAKE_ENROLLED",
      entityType: "ADMISSION_STUDENT_HANDOVER",
      entityId: String(row.id),
      after: {
        confirmation_id: input.confirmationId,
        user_id: provisioned.id,
        student_profile_id: String(row.student_profile_id),
        reused: provisioned.reused,
        provisioned: provisioned.provisioned,
      },
      reason: "Academics enrolled a confirmed admission.",
    });
  } catch (auditError) {
    logger.error("Student intake audit failed", {
      code: auditError instanceof Error ? auditError.name : "AUDIT",
    });
  }
  return {
    studentProfileId: String(row.student_profile_id),
    handoverId: String(row.id),
    alreadyCompleted: false,
  };
}

function parseAcademicsHandoverInput<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

export async function listActiveAwardingUniversitiesForAcademics(): Promise<
  Array<{ id: string; name: string; code: string }>
> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_awarding_universities")
    .select("id, name, code")
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("name");
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name ?? ""),
    code: String(row.code ?? ""),
  }));
}

export async function updateConfirmedStudentAwardingUniversity(input: unknown) {
  requireConfigured();
  await requireAcademicAdmin();
  const data = parseAcademicsHandoverInput(academicsEditConfirmedAwardingUniversitySchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("update_confirmed_student_awarding_university", {
    p_confirmation_id: data.confirmationId,
    p_university_id: data.awardingUniversityId,
    p_reason: data.reason,
    p_client_request_id: data.clientRequestId ?? null,
  });
  if (error) mapRpcError(error);
  return row;
}
