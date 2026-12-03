import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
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
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  isUserDataClassVisibleToActor,
  loadActorScopeContext,
  type ActorScopeContext,
} from "@/server/identity/service-scope";
import {
  loadSuperAdminCampusView,
  resolveActorCampusId,
} from "@/server/services/campuses/access";
import { isGlobalSuperAdminRole, type RoleCode } from "@/types/roles";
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

type ServiceClient = ReturnType<typeof createServiceRoleClient>;
type EmbeddedRole = { code?: string | null } | Array<{ code?: string | null }> | null;

function normalizedRoleCodes(rows: Array<{ roles?: EmbeddedRole }> | null | undefined): string[] {
  const codes: string[] = [];
  for (const row of rows ?? []) {
    const raw = row.roles;
    if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (entry?.code) codes.push(String(entry.code).trim().toUpperCase());
      }
    } else if (raw?.code) {
      codes.push(String(raw.code).trim().toUpperCase());
    }
  }
  return codes;
}

function rejectForeignClientCampus(actorCampusId: string, input: unknown) {
  if (!input || typeof input !== "object") return;
  const record = input as Record<string, unknown>;
  const raw = record.campusId ?? record.campus_id ?? record.campus;
  if (typeof raw !== "string") return;
  const clientCampusId = raw.trim();
  if (clientCampusId && clientCampusId !== actorCampusId) {
    throw new AppError(
      "FORBIDDEN",
      "You cannot create a student in a campus that differs from your active campus.",
    );
  }
}

async function assertActiveCampusInInstitution(
  service: ServiceClient,
  institutionId: string,
  campusId: string,
) {
  const { data, error } = await service
    .from("campuses")
    .select("id, status")
    .eq("id", campusId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) {
    logger.error("Student campus verification failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data || String(data.status ?? "").toUpperCase() !== "ACTIVE") {
    throw new AppError(
      "FORBIDDEN",
      "Your campus assignment is inactive or not available in this institution.",
    );
  }
}

async function resolveExistingEmailIdentityForStudent(
  service: ServiceClient,
  input: {
    institutionId: string;
    actorCampusId: string;
    actorUserId: string;
    scopeCtx: ActorScopeContext;
    officialEmail: string;
  },
): Promise<{ recoverableUserId: string | null }> {
  const { data: userRows, error: userError } = await service
    .from("users")
    .select("id, email, institution_id, status")
    .ilike("email", input.officialEmail);
  if (userError) {
    logger.error("Existing user lookup during student create failed", { code: userError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const exactUsers = (userRows ?? []).filter(
    (row) => String(row.email ?? "").trim().toLowerCase() === input.officialEmail,
  );
  if (exactUsers.length === 0) {
    return { recoverableUserId: null };
  }
  if (
    exactUsers.length > 1 ||
    exactUsers.some((row) => String(row.institution_id ?? "") !== input.institutionId)
  ) {
    throw new AppError(
      "CONFLICT",
      "This email is already associated with an account in another institution.",
      { fieldErrors: { officialEmail: "This official email cannot be used here." } },
    );
  }

  const existing = exactUsers[0]!;
  const existingUserId = String(existing.id);
  if (String(existing.status).toUpperCase() === "SUSPENDED") {
    throw new AppError("FORBIDDEN", "A suspended account cannot be recovered through student creation.");
  }

  if (
    !(await isUserDataClassVisibleToActor(
      input.scopeCtx,
      existingUserId,
      service,
      input.actorUserId,
    ))
  ) {
    throw new AppError(
      "FORBIDDEN",
      "This email belongs to a protected account outside your data scope and cannot be used here.",
      {
        fieldErrors: {
          officialEmail: "This email belongs to a protected account outside your data scope.",
        },
      },
    );
  }

  const [studentRes, facultyRes, rolesRes, modulesRes, campusRes, admissionsRes, moduleRolesRes] =
    await Promise.all([
      service.from("student_profiles").select("id").eq("user_id", existingUserId).maybeSingle(),
      service.from("faculty_profiles").select("id").eq("user_id", existingUserId).maybeSingle(),
      service.from("user_roles").select("status, roles(code)").eq("user_id", existingUserId),
      service
        .from("user_module_access")
        .select("module, status")
        .eq("user_id", existingUserId),
      service
        .from("user_campus_access")
        .select("campus_id")
        .eq("user_id", existingUserId)
        .eq("status", "ACTIVE"),
      service
        .from("admissions_memberships")
        .select("id")
        .eq("user_id", existingUserId)
        .maybeSingle(),
      service.from("user_module_roles").select("status, roles(code)").eq("user_id", existingUserId),
    ]);

  const admissionsMissing =
    admissionsRes.error &&
    (admissionsRes.error.code === "42P01" || admissionsRes.error.code === "PGRST205");
  if (
    studentRes.error ||
    facultyRes.error ||
    rolesRes.error ||
    moduleRolesRes.error ||
    modulesRes.error ||
    campusRes.error ||
    (admissionsRes.error && !admissionsMissing)
  ) {
    logger.error("Existing identity link verification failed during student create", {
      code:
        studentRes.error?.code ??
        facultyRes.error?.code ??
        rolesRes.error?.code ??
        moduleRolesRes.error?.code ??
        modulesRes.error?.code ??
        campusRes.error?.code ??
        admissionsRes.error?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  if (studentRes.data?.id) {
    throw new AppError("CONFLICT", "A student profile already exists for this email.", {
      fieldErrors: { officialEmail: "This official email is already linked to a student profile." },
    });
  }
  if (facultyRes.data?.id || admissionsRes.data?.id) {
    throw new AppError(
      "CONFLICT",
      "This email belongs to an existing staff account and cannot be registered as a student.",
      { fieldErrors: { officialEmail: "This email belongs to an existing staff account." } },
    );
  }

  const roleCodes = normalizedRoleCodes(
    [...(rolesRes.data ?? []), ...(moduleRolesRes.data ?? [])] as Array<{ roles?: EmbeddedRole }>,
  );
  if (roleCodes.some((code) => code !== "STUDENT")) {
    throw new AppError(
      "CONFLICT",
      "This email belongs to an existing staff or administrative account and cannot be registered as a student.",
      { fieldErrors: { officialEmail: "This email belongs to an existing non-student account." } },
    );
  }

  const modules = (modulesRes.data ?? []).map((row) =>
    String(row.module ?? "").trim().toUpperCase(),
  );
  if (modules.some((mod) => mod && mod !== "ACADEMICS")) {
    throw new AppError(
      "CONFLICT",
      "This email belongs to an existing institutional account outside student onboarding.",
      { fieldErrors: { officialEmail: "This email belongs to an existing institutional account." } },
    );
  }

  const campusRows = campusRes.data ?? [];
  if (
    campusRows.length > 1 ||
    campusRows.some((row) => String(row.campus_id ?? "") !== input.actorCampusId)
  ) {
    throw new AppError(
      "FORBIDDEN",
      "This account is already assigned to another campus and cannot be registered here.",
      { fieldErrors: { officialEmail: "This account belongs to another campus." } },
    );
  }

  // Only recover an identity that already entered student provisioning (has a STUDENT role
  // row); never auto-attach STUDENT to an unrelated existing account.
  if (!roleCodes.includes("STUDENT")) {
    throw new AppError(
      "CONFLICT",
      "An existing account already uses this email and cannot be converted to a student automatically.",
      { fieldErrors: { officialEmail: "An account already exists for this email." } },
    );
  }

  return { recoverableUserId: existingUserId };
}

async function compensateFailedStudentProvisioning(
  service: ServiceClient,
  input: { userId: string; institutionId: string },
) {
  try {
    const { data: profileRow, error: profileError } = await service
      .from("student_profiles")
      .select("id")
      .eq("user_id", input.userId)
      .maybeSingle();
    if (profileError) throw profileError;
    if (profileRow?.id) return false;

    const { error: userError } = await service
      .from("users")
      .update({ status: "INACTIVE", disabled_at: new Date().toISOString() })
      .eq("id", input.userId)
      .eq("institution_id", input.institutionId);

    if (userError) throw userError;

    const { data: roleRow, error: roleError } = await service
      .from("roles")
      .select("id")
      .eq("code", "STUDENT")
      .maybeSingle();
    if (roleError) throw roleError;
    if (roleRow?.id) {
      const { error: assignmentError } = await service
        .from("user_roles")
        .update({ status: "INACTIVE" })
        .eq("user_id", input.userId)
        .eq("role_id", roleRow.id);
      if (assignmentError) throw assignmentError;
    }

    const { error: moduleError } = await service
      .from("user_module_access")
      .update({ status: "INACTIVE" })
      .eq("user_id", input.userId)
      .eq("institution_id", input.institutionId)
      .eq("module", "ACADEMICS");
    if (moduleError) throw moduleError;
    return true;
  } catch (compError) {
    logger.error("Student provisioning compensation failed", {
      code: compError instanceof Error ? compError.name : "COMPENSATION_ERROR",
    });
    return false;
  }
}

export async function createStudent(input: unknown, requestedInstitutionId?: string) {
  requireConfigured();
  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Student provisioning requires a configured Supabase service role.",
    );
  }
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const actorCampusId = await resolveActorCampusId();
  rejectForeignClientCampus(actorCampusId, input);

  const parsed = studentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const service = createServiceRoleClient({ requestTimeoutMs: 10_000 });
  await assertActiveCampusInInstitution(service, institutionId, actorCampusId);
  const scopeCtx = await loadActorScopeContext(session.user.id, service);

  // Separate namespace from actual invitation emails: serialize the entire create/recover
  // workflow, including compensation, across server instances. No new table privileges.
  const creationLeaseKey = `student-profile:${parsed.data.officialEmail}`;
  const leaseStartedAt = Date.now();
  const { data: claimData, error: claimError } = await service.rpc("claim_student_auth_invite_lease", {
    p_institution_id: institutionId,
    p_normalized_email: creationLeaseKey,
    p_lease_ttl_seconds: 300,
  });
  if (claimError) throw new AppError("INTERNAL_ERROR", "Student creation is temporarily unavailable. No invitation was sent.");
  const claim = Array.isArray(claimData) ? claimData[0] : claimData;
  if (claim?.outcome !== "CLAIMED" || !claim.lease_token) {
    throw new AppError("CONFLICT", "Student creation is already in progress for this email. Wait before retrying.");
  }
  const assertCreationLeaseFresh = () => {
    // Stop well before expiry; reserve a minute for bounded profile/compensation writes.
    if (Date.now() - leaseStartedAt >= 240_000) {
      throw new AppError("CONFLICT", "Student creation timed out. Contact an administrator to verify the account before retrying.");
    }
  };
  try {
    await assertUniqueStudent(service, institutionId, parsed.data.registerNumber, parsed.data.officialEmail);
    const { recoverableUserId } = await resolveExistingEmailIdentityForStudent(service, {
      institutionId,
      actorCampusId,
      actorUserId: session.user.id,
      scopeCtx,
      officialEmail: parsed.data.officialEmail,
    });

    assertCreationLeaseFresh();
    const authUser = await provisionAuthUser({
      email: parsed.data.officialEmail,
      fullName: parsed.data.fullName,
      institutionId,
      role: "STUDENT",
      actorUserId: session.user.id,
      existingUserId: recoverableUserId,
      // Partial student recovery reuses the existing Auth/student identity without sending another email.
      reuseInvitedWithoutResend: Boolean(recoverableUserId),
      validateExistingIdentity: async (userId) => {
        assertCreationLeaseFresh();
        const checked = await resolveExistingEmailIdentityForStudent(service, {
          institutionId,
          actorCampusId,
          actorUserId: session.user.id,
          scopeCtx,
          officialEmail: parsed.data.officialEmail,
        });
        if (checked.recoverableUserId !== userId) {
          throw new AppError("CONFLICT", "This existing identity requires administrator review before student creation.");
        }
      },
    });

    assertCreationLeaseFresh();
    if (!(await isUserDataClassVisibleToActor(scopeCtx, authUser.id, service, session.user.id))) {
      await compensateFailedStudentProvisioning(service, { userId: authUser.id, institutionId });
      throw new AppError("FORBIDDEN", "The student identity could not be verified in your data scope. Contact an administrator.");
    }
    const actorRole = (session.roles[0] ?? "MODULE_ADMIN") as RoleCode;

    // Service-role insert after explicit server authz, campus, REAL/TEST scope, and identity
    // conflict validation — authenticated RLS on student_profiles restricts writes to Global
    // Super Admin only and triggers 42501 for campus-scoped Academics Admins after Auth invite.
    const { data, error } = await service
      .from("student_profiles")
      .insert({
        institution_id: institutionId,
        current_campus_id: actorCampusId,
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
      const { data: racedExisting } = await service
        .from("student_profiles")
        .select("id")
        .eq("institution_id", institutionId)
        .eq("user_id", authUser.id)
        .maybeSingle();

      if (racedExisting?.id) {
        throw new AppError("CONFLICT", "A student with this official email already exists.", {
          fieldErrors: { officialEmail: "This official email is already linked to a student profile." },
        });
      }

      assertCreationLeaseFresh();
      const compensated = await compensateFailedStudentProvisioning(service, {
        userId: authUser.id,
        institutionId,
      });

      if (error.code === "23505") {
        throw new AppError("CONFLICT", "A student with this register number or email already exists.", {
          fieldErrors: { registerNumber: "Verify register number and email are unique." },
        });
      }

      try {
        await writeAuditLog({
          institutionId,
          actorUserId: session.user.id,
          actorRole,
          action: "STUDENT_CREATION_FAILED",
          entityType: "USER",
          entityId: authUser.id,
          after: {
            register_number: parsed.data.registerNumber,
            campus_id: actorCampusId,
            compensated,
          },
          reason:
            compensated
              ? "Student profile insert failed after identity provisioning; account access deactivated pending retry."
              : "Student profile insert failed; compensation could not be confirmed and requires administrator review.",
        });
      } catch (auditErr) {
        logger.error("Student create failure audit failed", {
          code: auditErr instanceof Error ? auditErr.name : "AUDIT",
        });
      }

      logger.error("Student create failed", { code: error.code });
      throw new AppError(
        "INTERNAL_ERROR",
        compensated
          ? "The student profile could not be saved. Account access has been held inactive; retry to complete student creation without another invitation."
          : "The student profile could not be saved and account recovery could not be confirmed. Contact an administrator before retrying.",
        {
          fieldErrors: {
            failureCode: "STUDENT_PROFILE_PROVISION_FAILED",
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
      status: userStatusForStudent(parsed.data.status),
      fullName: parsed.data.fullName,
      phone: parsed.data.mobile,
    });
    await writeAuditLog({
      institutionId,
      actorUserId: session.user.id,
      actorRole,
      action: "STUDENT_CREATED",
      entityType: "STUDENT_PROFILE",
      entityId: data.id,
      after: {
        register_number: data.register_number,
        status: data.status,
        current_campus_id: actorCampusId,
        recovered_partial_identity: Boolean(recoverableUserId),
      },
    });
    await writeAuditLog({
      institutionId,
      actorUserId: session.user.id,
      actorRole,
      action: "USER_ROLE_ASSIGNED",
      entityType: "USER",
      entityId: authUser.id,
      after: { role: "STUDENT" },
    });
    return data as StudentProfile & { current_campus_id: string };
  } finally {
    try {
      const { error: releaseError } = await service.rpc("finalize_student_auth_invite_lease", {
        p_institution_id: institutionId,
        p_normalized_email: creationLeaseKey,
        p_lease_token: claim.lease_token,
        // FAILED releases this workflow-only key immediately; it never represents mail.
        p_outcome: "FAILED",
        p_cooldown_seconds: 0,
      });
      if (releaseError) logger.error("Student creation lock release failed", { code: releaseError.code });
    } catch {
      logger.error("Student creation lock release failed", { code: "LEASE_RELEASE_FAILED" });
    }
  }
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

async function assertUniqueStudent(
  supabase: ServiceClient,
  institutionId: string,
  registerNumber: string,
  email: string,
) {
  const [registerRes, emailRes] = await Promise.all([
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
  if (registerRes.error || emailRes.error) {
    logger.error("Student uniqueness verification failed", {
      code: registerRes.error?.code ?? emailRes.error?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const fieldErrors: Record<string, string> = {};
  if (registerRes.data) {
    fieldErrors.registerNumber = "This register number is already in use.";
  }
  if (emailRes.data) {
    fieldErrors.officialEmail = "This official email is already linked to a student profile.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    const message =
      fieldErrors.registerNumber && fieldErrors.officialEmail
        ? "A student with this register number and email already exists."
        : fieldErrors.registerNumber
          ? "A student with this register number already exists."
          : "A student with this official email already exists.";
    throw new AppError("CONFLICT", message, { fieldErrors });
  }
}
