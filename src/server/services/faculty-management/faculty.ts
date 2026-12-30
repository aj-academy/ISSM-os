import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { listOffset, type ListQuery } from "@/lib/pagination";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import { validateProfilePhoneInput } from "@/lib/academic/profile-phone";
import { facultyInputSchema, facultyStatusSchema, zodFieldErrors } from "@/lib/validation/people";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePeople, assertOwnsFaculty } from "@/server/authz/people";
import { assertExpectedSoftDeskCampusScope } from "@/server/academics/assert-soft-desk-campus-scope";
import { requireActiveUser, requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  grantInheritedCampusAccess,
  loadSuperAdminCampusView,
  resolveActorCampusIdForSession,
} from "@/server/services/campuses/access";
import { isCampusMembershipCurrentlyEffective } from "@/server/services/campuses/session-campus-prefetch";
import {
  provisionAuthUser,
  syncAppUserStatus,
  userStatusForFaculty,
} from "@/server/services/user-provisioning/provision";
import { isGlobalSuperAdminRole } from "@/types/roles";
import {
  buildAcademicStaffDirectory,
  parseAcademicStaffView,
  type AcademicStaffDirectoryCounts,
  type AcademicStaffDirectoryRow,
  type AcademicStaffFacultyProfileInput,
  type AcademicStaffRoleUserInput,
  type AcademicStaffView,
} from "@/lib/academics/academic-staff-directory";
import type { FacultyProfile } from "@/types/people";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

/**
 * Faculty user ids on the requested campus — start from faculty_profiles (dozens),
 * then intersect currently-effective ACTIVE campus access.
 */
async function facultyUserIdsOnCampus(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  campusId: string,
  statusFilter: string,
) {
  let facultyReq = supabase
    .from("faculty_profiles")
    .select("user_id")
    .eq("institution_id", institutionId);
  if (statusFilter !== "ALL") {
    facultyReq = facultyReq.eq("status", statusFilter);
  }
  const { data: facultyRows, error: facultyError } = await facultyReq;
  if (facultyError) {
    logger.error("Faculty directory failed", { code: facultyError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const facultyIds = [
    ...new Set((facultyRows ?? []).map((row) => String(row.user_id)).filter(Boolean)),
  ];
  if (facultyIds.length === 0) return [] as string[];

  const { data, error } = await supabase
    .from("user_campus_access")
    .select("user_id, effective_from, effective_to")
    .eq("institution_id", institutionId)
    .eq("campus_id", campusId)
    .eq("status", "ACTIVE")
    .in("user_id", facultyIds);
  if (error) {
    logger.error("Faculty campus roster failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const nowMs = Date.now();
  return [
    ...new Set(
      (data ?? [])
        .filter((row) =>
          isCampusMembershipCurrentlyEffective(
            row as { effective_from?: string | null; effective_to?: string | null },
            nowMs,
          ),
        )
        .map((row) => String(row.user_id))
        .filter(Boolean),
    ),
  ];
}

function applyFacultySearchFilter(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request: any,
  search: string,
) {
  if (!search) return request;
  const term = sanitizeSearchTerm(search);
  if (term.includes("@")) {
    return request.eq("official_email", term.toLowerCase());
  }
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(term)) {
    return request.eq("employee_id", term);
  }
  const filters = postgrestIlikeOr(["full_name"], term);
  return filters ? request.or(filters) : request;
}

export async function listFaculty(
  query: ListQuery,
  options?: { expectedCampusId?: unknown },
) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  if (options?.expectedCampusId !== undefined && options?.expectedCampusId !== null) {
    await assertExpectedSoftDeskCampusScope(session, options.expectedCampusId);
  }
  const supabase = await createAuthenticatedServerClient();
  const from = listOffset(query);

  // Single-campus staff: faculty_profiles RLS already scopes to that 1 campus.
  // Multi-campus staff & GSA with selected campus: intersect strictly with selected campus.
  let campusUserIds: string[] | null = null;
  if (isGlobalSuperAdminRole(session.roles)) {
    const view = await loadSuperAdminCampusView();
    if (view?.selected?.id) {
      campusUserIds = await facultyUserIdsOnCampus(
        supabase,
        session.user.institution_id,
        view.selected.id,
        query.status,
      );
      if (campusUserIds.length === 0) return { items: [], total: 0 };
    }
  } else if ((session.activeCampusIds?.length ?? 0) !== 1) {
    let selectedCampusId: string | null = null;
    try {
      selectedCampusId = await resolveActorCampusIdForSession(session);
    } catch {
      return { items: [], total: 0 };
    }
    campusUserIds = await facultyUserIdsOnCampus(
      supabase,
      session.user.institution_id,
      selectedCampusId,
      query.status,
    );
    if (campusUserIds.length === 0) return { items: [], total: 0 };
  }

  const buildBaseRequest = (withCount: boolean) => {
    let request = supabase
      .from("faculty_profiles")
      .select(
        "id, institution_id, user_id, employee_id, full_name, official_email, phone, department, designation, status, created_at, updated_at",
        withCount ? { count: "exact" } : undefined,
      )
      .eq("institution_id", session.user.institution_id)
      .order("id", { ascending: true });
    if (campusUserIds) {
      request = request.in("user_id", campusUserIds);
    }
    if (query.status !== "ALL") request = request.eq("status", query.status);
    request = applyFacultySearchFilter(request, query.search);
    return request;
  };

  // Page 1 fast path: fetch pageSize + 1 rows without count=exact; if all rows fit
  // on page 1 (typical small faculty rosters), exact total is rows.length with 0 count cost.
  if (from === 0) {
    const { data, error } = await buildBaseRequest(false).limit(query.pageSize + 1);
    if (error) {
      logger.error("Faculty list failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    const rows = (data ?? []) as FacultyProfile[];
    if (rows.length <= query.pageSize) {
      return { items: rows, total: rows.length };
    }
    let recount = supabase
      .from("faculty_profiles")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", session.user.institution_id);
    if (campusUserIds) recount = recount.in("user_id", campusUserIds);
    if (query.status !== "ALL") recount = recount.eq("status", query.status);
    recount = applyFacultySearchFilter(recount, query.search);
    const { count: headCount } = await recount;
    return { items: rows.slice(0, query.pageSize), total: headCount ?? rows.length };
  }

  const { data, error, count } = await buildBaseRequest(true).range(from, from + query.pageSize - 1);
  if (error) {
    // PostgREST 416 when offset is past the last row — empty page, not a hard failure.
    if (error.code === "PGRST103" || /range not satisfiable/i.test(error.message ?? "")) {
      if (typeof count === "number") {
        return { items: [] as FacultyProfile[], total: count };
      }
      let recount = supabase
        .from("faculty_profiles")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", session.user.institution_id);
      if (campusUserIds) recount = recount.in("user_id", campusUserIds);
      if (query.status !== "ALL") recount = recount.eq("status", query.status);
      recount = applyFacultySearchFilter(recount, query.search);
      const { count: headCount } = await recount;
      return { items: [] as FacultyProfile[], total: headCount ?? 0 };
    }
    logger.error("Faculty list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return { items: (data ?? []) as FacultyProfile[], total: count ?? 0 };
}

/**
 * Academic Staff Directory (Option A):
 * Combines Teaching Faculty (`faculty_profiles`), Academic Leadership (`ACADEMICS MODULE_ADMIN`),
 * and Academic Coordinators (`FACULTY_COORDINATOR`) on the selected server-validated campus.
 * Uses only the authenticated Supabase client under live RLS + REAL/TEST isolation,
 * never synthesizes `faculty_profiles`, and deduplicates strictly by `user_id`.
 */
export async function listAcademicStaffDirectory(
  query: ListQuery & { view?: AcademicStaffView | string },
  options?: { expectedCampusId?: unknown },
): Promise<{
  items: AcademicStaffDirectoryRow[];
  total: number;
  counts: AcademicStaffDirectoryCounts;
  view: AcademicStaffView;
}> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  if (options?.expectedCampusId !== undefined && options?.expectedCampusId !== null) {
    await assertExpectedSoftDeskCampusScope(session, options.expectedCampusId);
  }
  const view = parseAcademicStaffView(query.view ?? "all");
  const emptyCounts: AcademicStaffDirectoryCounts = {
    allStaff: 0,
    teachingFaculty: 0,
    leadershipAndCoordinators: 0,
  };

  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  let selectedCampusId: string | null = null;
  if (isGlobalSuperAdminRole(session.roles)) {
    const campusView = await loadSuperAdminCampusView();
    selectedCampusId = campusView?.selected?.id ?? null;
  } else if ((session.activeCampusIds?.length ?? 0) === 1) {
    selectedCampusId = session.activeCampusIds?.[0] ?? null;
  } else {
    try {
      selectedCampusId = await resolveActorCampusIdForSession(session);
    } catch {
      return { items: [], total: 0, counts: emptyCounts, view };
    }
  }

  const [rolesRes, modulesRes, facultyRes] = await Promise.all([
    supabase.from("roles").select("id, code").in("code", ["FACULTY_COORDINATOR", "MODULE_ADMIN"]),
    supabase.from("modules").select("id, code").eq("code", "ACADEMICS").eq("status", "ACTIVE"),
    supabase
      .from("faculty_profiles")
      .select(
        "id, institution_id, user_id, employee_id, full_name, official_email, phone, department, designation, status, created_at, updated_at",
      )
      .eq("institution_id", institutionId),
  ]);

  if (facultyRes.error) {
    logger.error("Academic staff faculty query failed", { code: facultyRes.error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const roleIdByCode = new Map<string, string>();
  for (const row of rolesRes.data ?? []) {
    if (row?.code && row?.id) roleIdByCode.set(String(row.code), String(row.id));
  }
  const coordinatorRoleId = roleIdByCode.get("FACULTY_COORDINATOR") ?? null;
  const moduleAdminRoleId = roleIdByCode.get("MODULE_ADMIN") ?? null;
  const academicsModuleId = (modulesRes.data ?? [])[0]?.id ? String((modulesRes.data ?? [])[0].id) : null;

  const [coordinatorRolesRes, moduleAdminsRes] = await Promise.all([
    coordinatorRoleId
      ? supabase
          .from("user_roles")
          .select("user_id")
          .eq("role_id", coordinatorRoleId)
          .eq("status", "ACTIVE")
      : Promise.resolve({ data: [] as Array<{ user_id: string }>, error: null }),
    moduleAdminRoleId && academicsModuleId
      ? supabase
          .from("user_module_roles")
          .select("user_id")
          .eq("institution_id", institutionId)
          .eq("module_id", academicsModuleId)
          .eq("role_id", moduleAdminRoleId)
          .eq("status", "ACTIVE")
      : Promise.resolve({ data: [] as Array<{ user_id: string }>, error: null }),
  ]);

  const facultyUserIds = (facultyRes.data ?? []).map((row) => String(row.user_id)).filter(Boolean);
  const coordinatorUserIds = new Set(
    (coordinatorRolesRes.data ?? []).map((row) => String(row.user_id)).filter(Boolean),
  );
  const leaderUserIds = new Set(
    (moduleAdminsRes.data ?? []).map((row) => String(row.user_id)).filter(Boolean),
  );
  const candidateUserIds = [
    ...new Set([...facultyUserIds, ...coordinatorUserIds, ...leaderUserIds]),
  ];

  if (candidateUserIds.length === 0) {
    return { items: [], total: 0, counts: emptyCounts, view };
  }

  // Chunk .in("user_id", ...) calls so large staff rosters never overflow PostgREST URL limits.
  const IN_CHUNK = 100;
  const effectiveCampusByUser = new Map<string, string[]>();
  const nowMs = Date.now();
  for (let i = 0; i < candidateUserIds.length; i += IN_CHUNK) {
    const chunk = candidateUserIds.slice(i, i + IN_CHUNK);
    let campusReq = supabase
      .from("user_campus_access")
      .select("user_id, campus_id, effective_from, effective_to")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("user_id", chunk);
    if (selectedCampusId) {
      campusReq = campusReq.eq("campus_id", selectedCampusId);
    }
    const campusRes = await campusReq;
    if (campusRes.error) {
      logger.error("Academic staff campus access query failed", { code: campusRes.error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of campusRes.data ?? []) {
      if (
        !isCampusMembershipCurrentlyEffective(
          row as { effective_from?: string | null; effective_to?: string | null },
          nowMs,
        )
      ) {
        continue;
      }
      const uid = typeof row.user_id === "string" ? row.user_id : "";
      const cid = typeof row.campus_id === "string" ? row.campus_id : "";
      if (!uid || !cid) continue;
      const list = effectiveCampusByUser.get(uid) ?? [];
      if (!list.includes(cid)) list.push(cid);
      effectiveCampusByUser.set(uid, list);
    }
  }

  const campusRoleLookupIds = [...new Set([...coordinatorUserIds, ...leaderUserIds])].filter((uid) =>
    effectiveCampusByUser.has(uid),
  );

  const userMetaById = new Map<string, AcademicStaffRoleUserInput>();
  for (let i = 0; i < campusRoleLookupIds.length; i += IN_CHUNK) {
    const chunk = campusRoleLookupIds.slice(i, i + IN_CHUNK);
    const { data: userRows, error: userError } = await supabase
      .from("users")
      .select("id, full_name, email, phone, status")
      .eq("institution_id", institutionId)
      .in("id", chunk);
    if (userError) {
      logger.error("Academic staff users lookup failed", { code: userError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const user of userRows ?? []) {
      userMetaById.set(String(user.id), {
        user_id: String(user.id),
        full_name: String(user.full_name ?? ""),
        email: String(user.email ?? ""),
        phone: typeof user.phone === "string" ? user.phone : null,
        status: String(user.status ?? "ACTIVE"),
      });
    }
  }

  const leadershipUsers: AcademicStaffRoleUserInput[] = [];
  for (const uid of leaderUserIds) {
    const meta = userMetaById.get(uid);
    if (meta) leadershipUsers.push(meta);
  }
  const coordinatorUsers: AcademicStaffRoleUserInput[] = [];
  for (const uid of coordinatorUserIds) {
    const meta = userMetaById.get(uid);
    if (meta) coordinatorUsers.push(meta);
  }

  return buildAcademicStaffDirectory({
    facultyProfiles: (facultyRes.data ?? []) as AcademicStaffFacultyProfileInput[],
    leadershipUsers,
    coordinatorUsers,
    effectiveCampusByUser,
    statusFilter: query.status,
    view,
    search: query.search,
    page: query.page,
    pageSize: query.pageSize,
  });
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
  const campusUserIds = await facultyUserIdsOnCampus(
    supabase,
    session.user.institution_id,
    await resolveActorCampusIdForSession(session),
    "ALL",
  );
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
  const campusUserIds = await facultyUserIdsOnCampus(
    supabase,
    session.user.institution_id,
    await resolveActorCampusIdForSession(session),
    "ALL",
  );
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
  const phoneCheck = validateProfilePhoneInput(input.phone, {
    required: true,
    fieldLabel: "Contact phone",
  });
  if (!phoneCheck.ok) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { phone: phoneCheck.message },
    });
  }
  const phone = phoneCheck.value;
  const alternateCheck = validateProfilePhoneInput(input.alternatePhone, {
    fieldLabel: "Alternate phone",
  });
  if (!alternateCheck.ok) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { alternatePhone: alternateCheck.message },
    });
  }
  const alternatePhone = alternateCheck.value;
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
  const campusUserIds = await facultyUserIdsOnCampus(
    supabase,
    session.user.institution_id,
    await resolveActorCampusIdForSession(session),
    "ALL",
  );
  if (!campusUserIds.includes(String(before.user_id))) throw new AppError("NOT_FOUND");
  const { data, error } = await supabase
    .from("faculty_profiles")
    .update({ status: parsed.data.status, updated_by: session.user.id })
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .select("id, user_id, status")
    .single();
  if (error) {
    logger.error("Faculty status update failed", { code: error.code });
    if (error.code === "42501" || error.code === "PGRST116") {
      throw new AppError(
        "FORBIDDEN",
        "You do not have permission to update this faculty member in your current campus scope.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Unable to update faculty status. Please try again.");
  }
  await syncAppUserStatus({
    userId: data.user_id,
    institutionId: session.user.institution_id,
    status: userStatusForFaculty(parsed.data.status),
  });
  const actorRole = session.roles.includes("GLOBAL_SUPER_ADMIN") || session.roles.includes("SUPER_ADMIN")
    ? "SUPER_ADMIN"
    : "MODULE_ADMIN";
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole,
    action: "FACULTY_STATUS_CHANGED",
    entityType: "FACULTY_PROFILE",
    entityId: parsed.data.id,
    before: { status: before.status },
    after: { status: data.status },
  });
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole,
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
