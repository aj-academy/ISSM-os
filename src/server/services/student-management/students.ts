import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { listOffset, type ListQuery } from "@/lib/pagination";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import { studentInputSchema, studentStatusSchema, zodFieldErrors } from "@/lib/validation/people";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePeople, assertOwnsStudent } from "@/server/authz/people";
import { requireActiveUser, requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  loadSuperAdminCampusView,
  resolveActorCampusId,
} from "@/server/services/campuses/access";
import { isGlobalSuperAdminRole } from "@/types/roles";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  provisionAuthUser,
  syncAppUserStatus,
  userStatusForStudent,
} from "@/server/services/user-provisioning/provision";
import type { StudentProfile } from "@/types/people";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

export async function listStudents(query: ListQuery) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const campusId = isGlobalSuperAdminRole(session.roles)
    ? (await loadSuperAdminCampusView())?.selected?.id ?? null
    : await resolveActorCampusId();
  if (!campusId) return { items: [], total: 0 };
  const from = listOffset(query);
  let request = supabase
    .from("student_profiles")
    .select(
      "id, institution_id, user_id, register_number, full_name, official_email, mobile, status, created_at, updated_at",
      { count: "exact" },
    )
    .eq("institution_id", session.user.institution_id)
    .eq("current_campus_id", campusId)
    .order("updated_at", { ascending: false })
    .range(from, from + query.pageSize - 1);

  if (query.status !== "ALL") {
    request = request.eq("status", query.status);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(
      ["register_number", "full_name", "official_email"],
      term,
    );
    if (filters) request = request.or(filters);
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Student list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return { items: (data ?? []) as StudentProfile[], total: count ?? 0 };
}

export { getOwnStudentProfile } from "@/server/services/student-management/own-student-profile";

export async function getManagedStudentProfile(id: string) {
  requireConfigured();
  const { requireMappingManager } = await import("@/server/authz/academic-access");
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_profiles")
    .select("*")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Student profile was not found.");
  return data as StudentProfile;
}

export async function getStudentById(id: string) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_profiles")
    .select("*")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) {
    logger.error("Student get failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Student profile was not found.");
  }
  return data as StudentProfile;
}

export async function createStudent(input: unknown, requestedInstitutionId?: string) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const parsed = studentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  await assertUniqueStudent(institutionId, parsed.data.registerNumber, parsed.data.officialEmail);
  const authUser = await provisionAuthUser({
    email: parsed.data.officialEmail,
    fullName: parsed.data.fullName,
    institutionId,
    role: "STUDENT",
    actorUserId: session.user.id,
  });

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_profiles")
    .insert({
      institution_id: institutionId,
      user_id: authUser.id,
      register_number: parsed.data.registerNumber,
      full_name: parsed.data.fullName,
      official_email: parsed.data.officialEmail,
      mobile: parsed.data.mobile,
      status: parsed.data.status,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "A student with this register number or email already exists.");
    }
    logger.error("Student create failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await syncAppUserStatus({
    userId: authUser.id,
    institutionId,
    status: userStatusForStudent(parsed.data.status),
    fullName: parsed.data.fullName,
  });
  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "STUDENT_CREATED",
    entityType: "STUDENT_PROFILE",
    entityId: data.id,
    after: { register_number: data.register_number, status: data.status },
  });
  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "USER_ROLE_ASSIGNED",
    entityType: "USER",
    entityId: authUser.id,
    after: { role: "STUDENT" },
  });
  return data as StudentProfile;
}

/** Student-owned contact fields only — never programme/batch/semester/section. */
export async function updateOwnStudentProfile(input: { mobile?: string | null }) {
  requireConfigured();
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: loadError } = await supabase
    .from("student_profiles")
    .select("id, user_id, mobile, institution_id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (loadError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Student profile was not found.");
  assertOwnsStudent(session.user.id, before.user_id);

  const mobileRaw = input.mobile?.trim() ?? "";
  const mobile = mobileRaw.length === 0 ? null : mobileRaw.slice(0, 20);

  const { data, error } = await supabase
    .from("student_profiles")
    .update({ mobile, updated_by: session.user.id })
    .eq("id", before.id)
    .eq("user_id", session.user.id)
    .select("*")
    .single();
  if (error) throw new AppError("INTERNAL_ERROR");

  await writeAuditLog({
    institutionId: before.institution_id,
    actorUserId: session.user.id,
    actorRole: "STUDENT",
    action: "STUDENT_UPDATED",
    entityType: "STUDENT_PROFILE",
    entityId: before.id,
    before: { mobile: before.mobile },
    after: { mobile: data.mobile },
    metadata: { self_service: true, fields: ["mobile"] },
  });
  return data as StudentProfile;
}

export async function updateStudent(id: string, input: unknown) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const parsed = studentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("student_profiles")
    .select("*")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");

  if (
    parsed.data.registerNumber.trim().toLowerCase() !==
    String(before.register_number ?? "").trim().toLowerCase()
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Register number is locked after creation to preserve academic traceability.",
      { fieldErrors: { registerNumber: "Register number cannot be modified after creation." } },
    );
  }
  if (
    before.user_id &&
    parsed.data.officialEmail.trim().toLowerCase() !==
      String(before.official_email ?? "").trim().toLowerCase()
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Official email is linked to the student's login account and cannot be modified here.",
      { fieldErrors: { officialEmail: "Official email cannot be changed after provisioning." } },
    );
  }

  const { data, error } = await supabase
    .from("student_profiles")
    .update({
      register_number: before.register_number,
      full_name: parsed.data.fullName,
      official_email: before.user_id ? before.official_email : parsed.data.officialEmail,
      mobile: parsed.data.mobile,
      status: parsed.data.status,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "A student with this register number or email already exists.");
    }
    throw new AppError("INTERNAL_ERROR");
  }
  await syncAppUserStatus({
    userId: data.user_id,
    institutionId: session.user.institution_id,
    status: userStatusForStudent(parsed.data.status),
    fullName: parsed.data.fullName,
  });
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "STUDENT_UPDATED",
    entityType: "STUDENT_PROFILE",
    entityId: id,
    before: {
      register_number: before.register_number,
      full_name: before.full_name,
      mobile: before.mobile,
      status: before.status,
    },
    after: {
      register_number: data.register_number,
      full_name: data.full_name,
      mobile: data.mobile,
      status: data.status,
    },
  });
  return data as StudentProfile;
}

export async function setStudentStatus(input: unknown) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const parsed = studentStatusSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid status.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("student_profiles")
    .select("id, user_id, status")
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
  const { data, error } = await supabase
    .from("student_profiles")
    .update({ status: parsed.data.status, updated_by: session.user.id })
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .select("id, user_id, status")
    .single();
  if (error) throw new AppError("INTERNAL_ERROR");
  await syncAppUserStatus({
    userId: data.user_id,
    institutionId: session.user.institution_id,
    status: userStatusForStudent(parsed.data.status),
  });
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "STUDENT_STATUS_CHANGED",
    entityType: "STUDENT_PROFILE",
    entityId: parsed.data.id,
    before: { status: before.status },
    after: { status: data.status },
  });
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "USER_STATUS_CHANGED",
    entityType: "USER",
    entityId: data.user_id,
    after: { status: userStatusForStudent(parsed.data.status) },
  });
  return data;
}

async function assertUniqueStudent(institutionId: string, registerNumber: string, email: string) {
  const supabase = await createAuthenticatedServerClient();
  const [{ data: byRegister }, { data: byEmail }] = await Promise.all([
    supabase
      .from("student_profiles")
      .select("id")
      .eq("institution_id", institutionId)
      .ilike("register_number", registerNumber)
      .maybeSingle(),
    supabase
      .from("student_profiles")
      .select("id")
      .eq("institution_id", institutionId)
      .ilike("official_email", email)
      .maybeSingle(),
  ]);
  if (byRegister || byEmail) {
    throw new AppError("CONFLICT", "A student with this register number or email already exists.");
  }
}
