import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { listOffset, type ListQuery } from "@/lib/pagination";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import { facultyInputSchema, facultyStatusSchema, zodFieldErrors } from "@/lib/validation/people";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePeople, assertOwnsFaculty } from "@/server/authz/people";
import { requireActiveUser, requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  grantInheritedCampusAccess,
  resolveActorCampusId,
} from "@/server/services/campuses/access";
import {
  provisionAuthUser,
  syncAppUserStatus,
  userStatusForFaculty,
} from "@/server/services/user-provisioning/provision";
import type { FacultyProfile } from "@/types/people";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

async function facultyUserIdsOnActorCampus(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
) {
  const campusId = await resolveActorCampusId();
  const { data, error } = await supabase
    .from("user_campus_access")
    .select("user_id")
    .eq("institution_id", institutionId)
    .eq("campus_id", campusId)
    .eq("status", "ACTIVE");
  if (error) {
    logger.error("Faculty campus roster failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return [...new Set((data ?? []).map((row) => String(row.user_id)).filter(Boolean))];
}

export async function listFaculty(query: ListQuery) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const campusUserIds = await facultyUserIdsOnActorCampus(supabase, session.user.institution_id);
  if (campusUserIds.length === 0) return { items: [], total: 0 };
  const from = listOffset(query);
  let request = supabase
    .from("faculty_profiles")
    .select(
      "id, institution_id, user_id, employee_id, full_name, official_email, phone, department, designation, status, created_at, updated_at",
      { count: "exact" },
    )
    .eq("institution_id", session.user.institution_id)
    .in("user_id", campusUserIds)
    .order("updated_at", { ascending: false })
    .range(from, from + query.pageSize - 1);
  if (query.status !== "ALL") request = request.eq("status", query.status);
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(
      ["employee_id", "full_name", "official_email"],
      term,
    );
    if (filters) request = request.or(filters);
  }
  const { data, error, count } = await request;
  if (error) {
    logger.error("Faculty list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return { items: (data ?? []) as FacultyProfile[], total: count ?? 0 };
}

export async function getOwnFacultyProfile() {
  requireConfigured();
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("faculty_profiles")
    .select("*")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Faculty profile was not found.");
  assertOwnsFaculty(session.user.id, data.user_id);
  return data as FacultyProfile;
}

export async function getFacultyById(id: string) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("faculty_profiles")
    .select("*")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Faculty profile was not found.");
  const campusUserIds = await facultyUserIdsOnActorCampus(supabase, session.user.institution_id);
  if (!campusUserIds.includes(String(data.user_id))) {
    throw new AppError("NOT_FOUND", "Faculty profile was not found.");
  }
  return data as FacultyProfile;
}

export async function createFaculty(input: unknown, requestedInstitutionId?: string) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const parsed = facultyInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  await assertUniqueFaculty(institutionId, parsed.data.employeeId, parsed.data.officialEmail);
  const authUser = await provisionAuthUser({
    email: parsed.data.officialEmail,
    fullName: parsed.data.fullName,
    institutionId,
    role: "FACULTY",
    actorUserId: session.user.id,
  });
  await grantInheritedCampusAccess(authUser.id, "ACADEMICS");
  // Service-role insert after authz — matches Academics staff invite. Authenticated
  // RLS WITH CHECK can fail after Auth invite succeeds, leaving orphan FACULTY users.
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("faculty_profiles")
    .insert({
      institution_id: institutionId,
      user_id: authUser.id,
      employee_id: parsed.data.employeeId,
      full_name: parsed.data.fullName,
      official_email: parsed.data.officialEmail,
      phone: parsed.data.phone,
      department: parsed.data.department,
      designation: parsed.data.designation,
      status: parsed.data.status,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "A faculty member with this employee ID or email already exists.");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "The account invitation was sent but the faculty profile could not be completed. Retry to finish provisioning without sending another invitation.",
      {
        fieldErrors: {
          failureCode: "FACULTY_PROFILE_PROVISION_FAILED",
          resolvedUserId: authUser.id,
          authProvisioned: "true",
          delivery: authUser.delivery,
        },
      },
    );
  }
  await syncAppUserStatus({
    userId: authUser.id,
    institutionId,
    status: userStatusForFaculty(parsed.data.status),
    fullName: parsed.data.fullName,
  });
  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "FACULTY_CREATED",
    entityType: "FACULTY_PROFILE",
    entityId: data.id,
    after: { employee_id: data.employee_id, status: data.status },
  });
  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "USER_ROLE_ASSIGNED",
    entityType: "USER",
    entityId: authUser.id,
    after: { role: "FACULTY" },
  });
  return data as FacultyProfile;
}

export async function updateFaculty(id: string, input: unknown) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const parsed = facultyInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("faculty_profiles")
    .select("*")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
  const campusUserIds = await facultyUserIdsOnActorCampus(supabase, session.user.institution_id);
  if (!campusUserIds.includes(String(before.user_id))) throw new AppError("NOT_FOUND");
  const { data, error } = await supabase
    .from("faculty_profiles")
    .update({
      employee_id: parsed.data.employeeId,
      full_name: parsed.data.fullName,
      official_email: parsed.data.officialEmail,
      phone: parsed.data.phone,
      department: parsed.data.department,
      designation: parsed.data.designation,
      status: parsed.data.status,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "A faculty member with this employee ID or email already exists.");
    }
    throw new AppError("INTERNAL_ERROR");
  }
  await syncAppUserStatus({
    userId: data.user_id,
    institutionId: session.user.institution_id,
    status: userStatusForFaculty(parsed.data.status),
    fullName: parsed.data.fullName,
  });
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "FACULTY_UPDATED",
    entityType: "FACULTY_PROFILE",
    entityId: id,
    before: { employee_id: before.employee_id, status: before.status },
    after: { employee_id: data.employee_id, status: data.status },
  });
  return data as FacultyProfile;
}

/** Faculty-owned personal fields only — never employee ID, official email, department, designation, or status. */
export async function updateOwnFacultyProfile(input: {
  fullName?: string | null;
  phone?: string | null;
  alternatePhone?: string | null;
  personalEmail?: string | null;
  address?: string | null;
  qualifications?: string | null;
  specialization?: string | null;
}) {
  requireConfigured();
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: loadError } = await supabase
    .from("faculty_profiles")
    .select(
      "id, user_id, full_name, phone, alternate_phone, personal_email, address, qualifications, specialization, institution_id, status",
    )
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (loadError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Faculty profile was not found.");
  assertOwnsFaculty(session.user.id, before.user_id);

  const fullNameRaw = String(input.fullName ?? "").trim();
  if (fullNameRaw.length < 2) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { fullName: "Enter your display name." },
    });
  }
  if (fullNameRaw.length > 120) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { fullName: "Display name is too long." },
    });
  }
  const phoneRaw = input.phone?.trim() ?? "";
  const phone = phoneRaw.length === 0 ? null : phoneRaw.slice(0, 20);
  const alternatePhone = optionalText(input.alternatePhone, 20, "alternatePhone", "Alternate phone");
  const personalEmail = optionalEmail(input.personalEmail);
  const address = optionalText(input.address, 300, "address", "Address");
  const qualifications = optionalText(input.qualifications, 500, "qualifications", "Qualifications");
  const specialization = optionalText(input.specialization, 200, "specialization", "Specialization");

  const { data, error } = await supabase
    .from("faculty_profiles")
    .update({
      full_name: fullNameRaw,
      phone,
      alternate_phone: alternatePhone,
      personal_email: personalEmail,
      address,
      qualifications,
      specialization,
      updated_by: session.user.id,
    })
    .eq("id", before.id)
    .eq("user_id", session.user.id)
    .select("*")
    .single();
  if (error) throw new AppError("INTERNAL_ERROR");

  // Preserve employment status; only sync display name onto the app user row.
  await syncAppUserStatus({
    userId: session.user.id,
    institutionId: before.institution_id,
    status: userStatusForFaculty(before.status),
    fullName: fullNameRaw,
  });

  await writeAuditLog({
    institutionId: before.institution_id,
    actorUserId: session.user.id,
    actorRole: "FACULTY",
    action: "FACULTY_UPDATED",
    entityType: "FACULTY_PROFILE",
    entityId: before.id,
    before: {
      full_name: before.full_name,
      phone: before.phone,
      alternate_phone: before.alternate_phone,
      personal_email: before.personal_email,
      address: before.address,
      qualifications: before.qualifications,
      specialization: before.specialization,
    },
    after: {
      full_name: data.full_name,
      phone: data.phone,
      alternate_phone: data.alternate_phone,
      personal_email: data.personal_email,
      address: data.address,
      qualifications: data.qualifications,
      specialization: data.specialization,
    },
    metadata: {
      self_service: true,
      fields: [
        "full_name",
        "phone",
        "alternate_phone",
        "personal_email",
        "address",
        "qualifications",
        "specialization",
      ],
    },
  });
  return data as FacultyProfile;
}

export async function setFacultyStatus(input: unknown) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const parsed = facultyStatusSchema.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION_ERROR", "Invalid status.");
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("faculty_profiles")
    .select("id, user_id, status")
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
  const campusUserIds = await facultyUserIdsOnActorCampus(supabase, session.user.institution_id);
  if (!campusUserIds.includes(String(before.user_id))) throw new AppError("NOT_FOUND");
  const { data, error } = await supabase
    .from("faculty_profiles")
    .update({ status: parsed.data.status, updated_by: session.user.id })
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .select("id, user_id, status")
    .single();
  if (error) throw new AppError("INTERNAL_ERROR");
  await syncAppUserStatus({
    userId: data.user_id,
    institutionId: session.user.institution_id,
    status: userStatusForFaculty(parsed.data.status),
  });
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "FACULTY_STATUS_CHANGED",
    entityType: "FACULTY_PROFILE",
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
    after: { status: userStatusForFaculty(parsed.data.status) },
  });
  return data;
}

function optionalText(
  value: string | null | undefined,
  max: number,
  field: string,
  label: string,
) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (text.length > max) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { [field]: `${label} is too long.` },
    });
  }
  return text;
}

function optionalEmail(value: string | null | undefined) {
  const email = String(value ?? "").trim().toLowerCase();
  if (!email) return null;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { personalEmail: "Enter a valid personal email or leave it blank." },
    });
  }
  return email;
}

async function assertUniqueFaculty(institutionId: string, employeeId: string, email: string) {
  const supabase = await createAuthenticatedServerClient();
  const [{ data: byEmployee }, { data: byEmail }] = await Promise.all([
    supabase
      .from("faculty_profiles")
      .select("id")
      .eq("institution_id", institutionId)
      .ilike("employee_id", employeeId)
      .maybeSingle(),
    supabase
      .from("faculty_profiles")
      .select("id")
      .eq("institution_id", institutionId)
      .ilike("official_email", email)
      .maybeSingle(),
  ]);
  if (byEmployee || byEmail) {
    throw new AppError("CONFLICT", "A faculty member with this employee ID or email already exists.");
  }
}
