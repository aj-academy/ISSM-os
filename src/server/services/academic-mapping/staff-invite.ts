import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { grantInheritedCampusAccess, resolveActorCampusId } from "@/server/services/campuses/access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { isUserDataClassVisibleToActor, loadActorScopeContext } from "@/server/identity/service-scope";
import { assignCoordinatorScope } from "@/server/services/academic-mapping/scopes";
import {
  provisionAuthUser,
  sendStaffActivationInviteEmail,
  syncAppUserStatus,
  type AuthIdentityDelivery,
} from "@/server/services/user-provisioning/provision";
import { userStatusForFaculty } from "@/lib/people/account-status";
import {
  deriveAcademicsInvitationStatus,
  STAFF_INVITE_RESEND_COOLDOWN_MS,
  type StaffInviteAuditSnapshot,
} from "@/lib/academic/staff-invitation-status";
import {
  formatAssignedCampusNames,
  resolveAcademicsStaffActionState,
  resolveCanonicalCampusName,
} from "@/lib/academic/staff-campus-display";
import {
  ACADEMICS_STAFF_INVITATION_MAIL_EVENT,
  ACADEMICS_STAFF_INVITE_ROLES,
  ACADEMICS_STAFF_ROLE_LABELS,
  isAcademicsStaffInviteRole,
  type AcademicsStaffInviteRole,
} from "@/lib/academic/staff-invite-roles";
import { isSyntheticIdentityEmail } from "@/lib/identity/data-class";
import { maybeSendInstitutionStaffWelcomeEmail } from "@/server/services/email/institution-welcome";
import type {
  AcademicsStaffScopeInput,
  AcademicsTeamMember,
} from "@/types/academics-staff";

export type { AcademicsStaffInviteRole, AcademicsStaffScopeInput, AcademicsTeamMember };
export { ACADEMICS_STAFF_INVITE_ROLES, ACADEMICS_STAFF_INVITATION_MAIL_EVENT };

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}


function rejectForeignClientCampus(actorCampusId: string, input: unknown) {
  if (!input || typeof input !== "object") return;
  const record = input as Record<string, unknown>;
  const raw = record.campusId ?? record.campus_id ?? record.campus;
  if (typeof raw !== "string") return;
  const clientCampusId = raw.trim();
  if (clientCampusId && clientCampusId !== actorCampusId) {
    throw new AppError("FORBIDDEN", "You cannot use a campus that differs from the selected campus.");
  }
}

/** No active campus row may be granted the actor campus. A different campus is refused. */
async function assertCanInheritCampus(userId: string, actorCampusId: string) {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("user_campus_access")
    .select("campus_id")
    .eq("user_id", userId)
    .eq("status", "ACTIVE");
  if (error) throw new AppError("INTERNAL_ERROR");
  const rows = data ?? [];
  if (rows.length > 1) {
    throw new AppError("FORBIDDEN", "Campus access is ambiguous and cannot be used.");
  }
  const campusId = rows[0]?.campus_id as string | undefined;
  if (campusId && campusId !== actorCampusId) {
    throw new AppError("FORBIDDEN", "You cannot assign a user to another campus.");
  }
}

async function assertUserOnActorCampus(userId: string, actorCampusId: string) {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("user_campus_access")
    .select("campus_id")
    .eq("user_id", userId)
    .eq("status", "ACTIVE");
  if (error) throw new AppError("INTERNAL_ERROR");
  const rows = data ?? [];
  if (rows.length !== 1 || rows[0]?.campus_id !== actorCampusId) {
    throw new AppError("FORBIDDEN", "That user is not on your campus.");
  }
}

async function resolveSectionContext(
  institutionId: string,
  actorCampusId: string,
  scope: AcademicsStaffScopeInput,
): Promise<{
  programmeId: string;
  academicYearId: string;
  semesterId: string;
  sectionId: string;
  batchId: string;
}> {
  const supabase = await createAuthenticatedServerClient();
  const { data: section, error } = await supabase
    .from("sections")
    .select("id, batch_id, semester_id, institution_id, campus_id")
    .eq("id", scope.sectionId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!section) throw new AppError("VALIDATION_ERROR", "Select a valid section.");
  if (section.campus_id !== actorCampusId) {
    throw new AppError("FORBIDDEN", "That section belongs to another campus.");
  }

  const { data: batch } = await supabase
    .from("batches")
    .select("id, programme_id, academic_year_id, campus_id")
    .eq("id", section.batch_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!batch) throw new AppError("VALIDATION_ERROR", "Section batch could not be resolved.");
  if (batch.campus_id !== actorCampusId) {
    throw new AppError("FORBIDDEN", "That programme cohort belongs to another campus.");
  }

  const { data: semester } = await supabase
    .from("semesters")
    .select("id, programme_id")
    .eq("id", scope.semesterId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!semester) throw new AppError("VALIDATION_ERROR", "Select a valid semester.");

  if (batch.programme_id !== scope.programmeId || semester.programme_id !== scope.programmeId) {
    throw new AppError("VALIDATION_ERROR", "Selected access does not match the programme.");
  }
  if (section.semester_id !== scope.semesterId) {
    throw new AppError("VALIDATION_ERROR", "Selected section does not belong to this semester.");
  }
  if (batch.academic_year_id !== scope.academicYearId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Selected section does not belong to this academic year.",
    );
  }

  return {
    programmeId: scope.programmeId,
    academicYearId: scope.academicYearId,
    semesterId: scope.semesterId,
    sectionId: scope.sectionId,
    batchId: batch.id,
  };
}

async function findUserByEmail(institutionId: string, email: string) {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("users")
    .select("id, full_name, email, status")
    .eq("institution_id", institutionId)
    .ilike("email", email)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return data;
}

async function activeCampusUserIds(actorCampusId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("user_campus_access")
    .select("user_id")
    .eq("campus_id", actorCampusId)
    .eq("status", "ACTIVE");
  if (error) throw new AppError("INTERNAL_ERROR");
  return new Set((data ?? []).map((row) => row.user_id as string));
}

async function getActiveUserRoleId(userId: string, roleCode: AcademicsStaffInviteRole) {
  const supabase = createServiceRoleClient();
  const { data: roleRow } = await supabase.from("roles").select("id").eq("code", roleCode).maybeSingle();
  if (!roleRow) throw new AppError("INTERNAL_ERROR", "Required role is missing.");
  const { data } = await supabase
    .from("user_roles")
    .select("id")
    .eq("user_id", userId)
    .eq("role_id", roleRow.id)
    .eq("status", "ACTIVE")
    .maybeSingle();
  return data?.id ?? null;
}

type AuthInvitationProbe = {
  authLookupOk: boolean;
  invitedAt: string | null;
  emailConfirmedAt: string | null;
  lastSignInAt: string | null;
};

async function probeAuthInvitationState(userId: string): Promise<AuthInvitationProbe> {
  try {
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    if (error || !data?.user) {
      return {
        authLookupOk: false,
        invitedAt: null,
        emailConfirmedAt: null,
        lastSignInAt: null,
      };
    }
    return {
      authLookupOk: true,
      invitedAt: data.user.invited_at ?? null,
      emailConfirmedAt: data.user.email_confirmed_at ?? data.user.confirmed_at ?? null,
      lastSignInAt: data.user.last_sign_in_at ?? null,
    };
  } catch {
    return {
      authLookupOk: false,
      invitedAt: null,
      emailConfirmedAt: null,
      lastSignInAt: null,
    };
  }
}

async function loadLatestStaffInviteAudits(
  institutionId: string,
  userIds: readonly string[],
): Promise<Map<string, StaffInviteAuditSnapshot>> {
  const map = new Map<string, StaffInviteAuditSnapshot>();
  if (userIds.length === 0) return map;
  try {
    const service = createServiceRoleClient();
    const { data, error } = await service
      .from("audit_logs")
      .select("entity_id, action, after_json, created_at")
      .eq("institution_id", institutionId)
      .eq("entity_type", "USER")
      .in("entity_id", [...userIds])
      .in("action", [
        "ACADEMICS_STAFF_INVITATION_CREATED",
        "ACADEMICS_STAFF_INVITATION_RESENT",
      ])
      .order("created_at", { ascending: false })
      .limit(Math.max(50, userIds.length * 4));
    if (error) return map;
    for (const row of data ?? []) {
      const entityId = row.entity_id as string | null;
      if (!entityId || map.has(entityId)) continue;
      const after = (
        row.after_json && typeof row.after_json === "object" ? row.after_json : {}
      ) as Record<string, unknown>;
      map.set(entityId, {
        action: String(row.action ?? ""),
        delivery: typeof after.delivery === "string" ? after.delivery : null,
        failed: after.failed === true,
        createdAt: String(row.created_at ?? ""),
      });
    }
  } catch {
    // Non-fatal: degrade cleanly when audit lookup fails.
  }
  return map;
}

async function loadAssignedCampusesByUser(
  institutionId: string,
  userIds: readonly string[],
): Promise<Map<string, Array<{ id: string; code: string; name: string; displayOrder: number | null }>>> {
  const map = new Map<
    string,
    Array<{ id: string; code: string; name: string; displayOrder: number | null }>
  >();
  if (userIds.length === 0) return map;
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("user_campus_access")
    .select("user_id, campus_id, campuses!inner(id, code, name, display_order)")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("user_id", [...userIds]);
  if (error) return map;
  for (const row of data ?? []) {
    const campus = Array.isArray(row.campuses) ? row.campuses[0] : row.campuses;
    if (!campus || !row.user_id) continue;
    const list = map.get(row.user_id) ?? [];
    if (!list.some((item) => item.id === campus.id)) {
      list.push({
        id: String(campus.id),
        code: String(campus.code ?? ""),
        name: resolveCanonicalCampusName({
          code: campus.code,
          name: campus.name,
        }) ?? String(campus.name ?? campus.code ?? ""),
        displayOrder:
          typeof campus.display_order === "number" ? campus.display_order : null,
      });
    }
    map.set(row.user_id, list);
  }
  return map;
}

async function loadProtectedAdminUserIds(
  institutionId: string,
  userIds: readonly string[],
): Promise<Set<string>> {
  const protectedIds = new Set<string>();
  if (userIds.length === 0) return protectedIds;
  const service = createServiceRoleClient();
  const [{ data: platformAdminRows }, { data: moduleAdminRows }] = await Promise.all([
    service
      .from("user_roles")
      .select("user_id, roles!inner(code)")
      .eq("status", "ACTIVE")
      .in("user_id", [...userIds]),
    service
      .from("user_module_roles")
      .select("user_id, modules!inner(code), roles!inner(code)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("user_id", [...userIds]),
  ]);

  for (const row of platformAdminRows ?? []) {
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (role?.code === "GLOBAL_SUPER_ADMIN" || role?.code === "SUPER_ADMIN") {
      protectedIds.add(String(row.user_id));
    }
  }
  for (const row of moduleAdminRows ?? []) {
    const mod = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (mod?.code === "ACADEMICS" && role?.code === "MODULE_ADMIN") {
      protectedIds.add(String(row.user_id));
    }
  }
  return protectedIds;
}

function legacyInvitationStatus(
  accountStatus: AcademicsTeamMember["accountStatus"],
  lifecycleStatus: AcademicsTeamMember["invitationLifecycleStatus"],
): AcademicsTeamMember["invitationStatus"] {
  if (accountStatus === "INACTIVE" || accountStatus === "SUSPENDED") return "Inactive";
  if (
    lifecycleStatus === "INVITATION_PENDING" ||
    lifecycleStatus === "INVITATION_EXPIRED" ||
    lifecycleStatus === "INVITATION_FAILED"
  ) {
    return "Pending Invitation";
  }
  return "Active";
}

async function ensureFacultyProfile(input: {
  userId: string;
  institutionId: string;
  fullName: string;
  email: string;
  phone?: string | null;
  actorUserId: string;
}) {
  // Service-role write after server authz: authenticated RLS campus WITH CHECK can
  // fail for newly provisioned users even after campus grant, leaving Auth invite
  // orphans with FACULTY role but no faculty_profiles row.
  const supabase = createServiceRoleClient();
  const { data: existing } = await supabase
    .from("faculty_profiles")
    .select("id")
    .eq("institution_id", input.institutionId)
    .eq("user_id", input.userId)
    .maybeSingle();
  if (existing) return existing.id as string;

  const local = input.email.split("@")[0]?.replace(/[^a-z0-9]/gi, "").slice(0, 12) || "FAC";
  const employeeId = `FAC-${local}-${input.userId.replace(/-/g, "").slice(0, 6)}`.toUpperCase();

  const { data, error } = await supabase
    .from("faculty_profiles")
    .insert({
      institution_id: input.institutionId,
      user_id: input.userId,
      employee_id: employeeId,
      full_name: input.fullName,
      official_email: input.email,
      phone: input.phone ?? null,
      department: null,
      designation: null,
      status: "ACTIVE",
      created_by: input.actorUserId,
      updated_by: input.actorUserId,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") {
      const { data: raced } = await supabase
        .from("faculty_profiles")
        .select("id")
        .eq("institution_id", input.institutionId)
        .eq("user_id", input.userId)
        .maybeSingle();
      if (raced?.id) return raced.id as string;
      throw new AppError(
        "CONFLICT",
        "An account or invitation already exists for this email.",
      );
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "The staff account was invited but the faculty profile could not be completed. Retry to finish provisioning without sending another invitation.",
      {
        fieldErrors: {
          failureCode: "FACULTY_PROFILE_PROVISION_FAILED",
          resolvedUserId: input.userId,
          authProvisioned: "true",
        },
      },
    );
  }
  return data.id as string;
}

async function hasFacultyProfile(institutionId: string, userId: string) {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("faculty_profiles")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return Boolean(data?.id);
}

/**
 * Academics Module Admin invites a lower-role user and assigns academic scope.
 * Reuses Supabase Auth invite (no parallel invitation table).
 * Does not return or store setup URLs — Copy Setup Link is not available in this phase.
 */
export async function inviteAcademicsStaff(input: {
  fullName: string;
  email: string;
  phone?: string | null;
  role: string;
  scopes: AcademicsStaffScopeInput[];
}) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone?.trim() || null;

  if (!fullName) throw new AppError("VALIDATION_ERROR", "Full name is required.");
  if (!email || !email.includes("@")) {
    throw new AppError("VALIDATION_ERROR", "A valid email is required.");
  }
  if (!isAcademicsStaffInviteRole(input.role)) {
    throw new AppError("VALIDATION_ERROR", "Select a valid Academics role.");
  }
  if (!input.scopes.length) {
    throw new AppError("VALIDATION_ERROR", "Add at least one academic access scope.");
  }
  const actorCampusId = await resolveActorCampusId();
  rejectForeignClientCampus(actorCampusId, input);

  const institutionId = session.user.institution_id;
  const resolvedScopes = [];
  for (const scope of input.scopes) {
    resolvedScopes.push(await resolveSectionContext(institutionId, actorCampusId, scope));
  }

  const scopeCtx = await loadActorScopeContext(session.user.id);
  if (scopeCtx.actorKind === "REAL" && isSyntheticIdentityEmail(email)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Synthetic test email addresses cannot be provisioned as real institutional users.",
    );
  }
  const existing = await findUserByEmail(institutionId, email);
  if (existing) {
    if (!(await isUserDataClassVisibleToActor(scopeCtx, existing.id, undefined, session.user.id))) {
      throw new AppError(
        "FORBIDDEN",
        "This email belongs to a protected account outside your data scope and cannot be invited here.",
      );
    }
    await assertCanInheritCampus(existing.id, actorCampusId);
  }
  let userId: string;
  let reused = false;
  let delivery: AuthIdentityDelivery = "INVITE_SENT";
  let provisioned = false;

  if (existing) {
    const existingRoleId = await getActiveUserRoleId(existing.id, input.role);
    if (existingRoleId && input.role === "FACULTY_COORDINATOR") {
      await grantInheritedCampusAccess(existing.id, "ACADEMICS");
      // Grant additional scopes to existing coordinator — no duplicate identity.
      for (const scope of resolvedScopes) {
        await assignCoordinatorScope({
          userRoleId: existingRoleId,
          programmeId: scope.programmeId,
          batchId: scope.batchId,
          semesterId: scope.semesterId,
          sectionId: scope.sectionId,
        });
      }
      await writeAuditLog({
        institutionId,
        actorUserId: session.user.id,
        actorRole: "MODULE_ADMIN",
        action: "COORDINATOR_SCOPE_ASSIGNED",
        entityType: "USER",
        entityId: existing.id,
        after: {
          role: input.role,
          scopes: resolvedScopes.map((s) => ({
            programmeId: s.programmeId,
            semesterId: s.semesterId,
            sectionId: s.sectionId,
          })),
          mailEvent: ACADEMICS_STAFF_INVITATION_MAIL_EVENT,
        },
      });
      return {
        userId: existing.id,
        email: existing.email,
        fullName: existing.full_name,
        role: input.role,
        reused: true,
        provisioned: false,
        delivery: "REUSED" as const,
        outcome: "ACCESS_ASSIGNED" as const,
      };
    }
    if (existingRoleId && input.role === "FACULTY") {
      const profileReady = await hasFacultyProfile(institutionId, existing.id);
      if (profileReady) {
        throw new AppError(
          "CONFLICT",
          "An account or invitation already exists for this email.",
        );
      }
      // Partial prior invite: Auth/role/campus may exist without faculty_profiles.
      // Complete the profile without re-sending an invitation email.
      userId = existing.id;
      reused = true;
      provisioned = false;
      delivery = "REUSED";
    } else if (existingRoleId) {
      throw new AppError(
        "CONFLICT",
        "An account or invitation already exists for this email.",
      );
    } else {
      const authUser = await provisionAuthUser({
        email,
        fullName: existing.full_name || fullName,
        institutionId,
        role: input.role,
        actorUserId: session.user.id,
        existingUserId: existing.id,
        inviteRedirectModule: "ACADEMICS",
        actorScopeIds: scopeCtx.actorScopeIds,
      });
      userId = authUser.id;
      reused = authUser.reused;
      provisioned = authUser.provisioned;
      delivery = authUser.delivery;
    }
  } else {
    const authUser = await provisionAuthUser({
      email,
      fullName,
      institutionId,
      role: input.role,
      actorUserId: session.user.id,
      inviteRedirectModule: "ACADEMICS",
      actorScopeIds: scopeCtx.actorScopeIds,
      validateExistingIdentity: async (candidateUserId) => {
        const service = createServiceRoleClient();
        if (
          !(await isUserDataClassVisibleToActor(
            scopeCtx,
            candidateUserId,
            service,
            session.user.id,
          ))
        ) {
          throw new AppError(
            "FORBIDDEN",
            "This email belongs to a protected account outside your data scope and cannot be invited here.",
          );
        }
        await assertCanInheritCampus(candidateUserId, actorCampusId);
      },
    });
    userId = authUser.id;
    reused = authUser.reused;
    provisioned = authUser.provisioned;
    delivery = authUser.delivery;
    // Guard against cross-institution or cross-scope Auth-only accounts.
    const service = createServiceRoleClient();
    const { data: resolvedUser } = await service
      .from("users")
      .select("id, institution_id")
      .eq("id", userId)
      .maybeSingle();
    if (!resolvedUser || resolvedUser.institution_id !== institutionId) {
      throw new AppError(
        "FORBIDDEN",
        "This email belongs to a user in another institution and cannot be invited here.",
      );
    }
    if (!(await isUserDataClassVisibleToActor(scopeCtx, userId, service, session.user.id))) {
      throw new AppError(
        "FORBIDDEN",
        "This email belongs to a protected account outside your data scope and cannot be invited here.",
      );
    }
    await assertCanInheritCampus(userId, actorCampusId);
  }

  await syncAppUserStatus({
    userId,
    institutionId,
    status: "ACTIVE",
    fullName,
    phone,
  });

  await grantInheritedCampusAccess(userId, "ACADEMICS");

  if (input.role === "FACULTY") {
    await ensureFacultyProfile({
      userId,
      institutionId,
      fullName,
      email,
      phone,
      actorUserId: session.user.id,
    });
    await syncAppUserStatus({
      userId,
      institutionId,
      status: userStatusForFaculty("ACTIVE"),
      fullName,
      phone,
    });
  }

  if (input.role === "FACULTY_COORDINATOR") {
    const userRoleId = await getActiveUserRoleId(userId, "FACULTY_COORDINATOR");
    if (!userRoleId) throw new AppError("INTERNAL_ERROR", "Coordinator role could not be assigned.");
    for (const scope of resolvedScopes) {
      await assignCoordinatorScope({
        userRoleId,
        programmeId: scope.programmeId,
        batchId: scope.batchId,
        semesterId: scope.semesterId,
        sectionId: scope.sectionId,
      });
    }
  }

  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: "MODULE_ADMIN",
    action: "ACADEMICS_STAFF_INVITATION_CREATED",
    entityType: "USER",
    entityId: userId,
    after: {
      role: input.role,
      delivery,
      reused,
      scopes: resolvedScopes.map((s) => ({
        programmeId: s.programmeId,
        academicYearId: s.academicYearId,
        semesterId: s.semesterId,
        sectionId: s.sectionId,
      })),
      facultyMappingRequired: input.role === "FACULTY",
      mailEvent: ACADEMICS_STAFF_INVITATION_MAIL_EVENT,
    },
  });

  if (delivery === "INVITE_SENT") {
    await maybeSendInstitutionStaffWelcomeEmail({
      to: email,
      fullName,
      roleLabel: ACADEMICS_STAFF_ROLE_LABELS[input.role],
      module: "ACADEMICS",
      activationInviteSent: true,
      idempotencyKey: `staff-welcome:academics:${userId}:${input.role}`,
    });
  }

  return {
    userId,
    email,
    fullName,
    role: input.role,
    reused,
    provisioned,
    delivery,
    outcome: (reused ? "ACCESS_ASSIGNED" : "INVITATION_CREATED") as
      | "INVITATION_CREATED"
      | "ACCESS_ASSIGNED",
  };
}

export async function listAcademicsTeam(): Promise<AcademicsTeamMember[]> {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const actorCampusId = await resolveActorCampusId();
  const campusUserIds = await activeCampusUserIds(actorCampusId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  const { data: roleRows } = await supabase
    .from("roles")
    .select("id, code")
    .in("code", [...ACADEMICS_STAFF_INVITE_ROLES]);
  const roleById = new Map((roleRows ?? []).map((row) => [row.id, row.code as AcademicsStaffInviteRole]));
  const roleIds = [...roleById.keys()];
  if (!roleIds.length) return [];

  const { data: userRoles, error } = await supabase
    .from("user_roles")
    .select(
      "id, user_id, role_id, status, users!user_roles_user_id_fkey!inner(id, full_name, email, phone, status, institution_id)",
    )
    .in("role_id", roleIds)
    .eq("status", "ACTIVE");
  if (error) throw new AppError("INTERNAL_ERROR");

  const options = {
    programmes: new Map<string, string>(),
    semesters: new Map<string, string>(),
    sections: new Map<string, string>(),
    years: new Map<string, string>(),
    batches: new Map<string, { yearId: string | null }>(),
  };

  const [programmes, semesters, sections, years, batches] = await Promise.all([
    supabase.from("programmes").select("id, name, code").eq("institution_id", institutionId),
    supabase.from("semesters").select("id, name").eq("institution_id", institutionId),
    supabase.from("sections").select("id, name, batch_id, campus_id").eq("institution_id", institutionId).eq("campus_id", actorCampusId),
    supabase.from("academic_years").select("id, name, code").eq("institution_id", institutionId),
    supabase.from("batches").select("id, academic_year_id, campus_id").eq("institution_id", institutionId).eq("campus_id", actorCampusId),
  ]);
  for (const row of programmes.data ?? []) {
    options.programmes.set(row.id, `${row.code} — ${row.name}`);
  }
  for (const row of semesters.data ?? []) options.semesters.set(row.id, row.name);
  for (const row of sections.data ?? []) options.sections.set(row.id, row.name);
  for (const row of years.data ?? []) {
    options.years.set(row.id, `${row.code} — ${row.name}`);
  }
  for (const row of batches.data ?? []) {
    options.batches.set(row.id, { yearId: row.academic_year_id });
  }

  const coordinatorRoleIds = (userRoles ?? [])
    .filter((row) => roleById.get(row.role_id) === "FACULTY_COORDINATOR")
    .map((row) => row.id);
  const scopeByRole = new Map<string, AcademicsTeamMember["scopes"]>();
  if (coordinatorRoleIds.length) {
    const { data: scopes } = await supabase
      .from("user_role_scopes")
      .select("id, user_role_id, programme_id, batch_id, semester_id, section_id")
      .in("user_role_id", coordinatorRoleIds);
    for (const scope of scopes ?? []) {
      if (!scope.batch_id || !options.batches.has(scope.batch_id)) continue;
      if (scope.section_id && !options.sections.has(scope.section_id)) continue;
      const yearId = options.batches.get(scope.batch_id)?.yearId ?? null;
      const list = scopeByRole.get(scope.user_role_id) ?? [];
      list.push({
        id: scope.id,
        programmeId: scope.programme_id,
        batchId: scope.batch_id,
        semesterId: scope.semester_id,
        sectionId: scope.section_id,
        programmeLabel: options.programmes.get(scope.programme_id ?? "") ?? "Programme",
        semesterLabel: options.semesters.get(scope.semester_id ?? "") ?? "All semesters",
        sectionLabel: options.sections.get(scope.section_id ?? "") ?? "All sections",
        academicYearLabel: yearId ? options.years.get(yearId) ?? "—" : "—",
      });
      scopeByRole.set(scope.user_role_id, list);
    }
  }

  const pending: AcademicsTeamMember[] = [];
  for (const row of userRoles ?? []) {
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    if (!user || user.institution_id !== institutionId) continue;
    if (!campusUserIds.has(user.id)) continue;
    const role = roleById.get(row.role_id);
    if (!role) continue;
    const accountStatus = (user.status as AcademicsTeamMember["accountStatus"]) ?? "ACTIVE";
    pending.push({
      userId: user.id,
      userRoleId: row.id,
      fullName: user.full_name,
      email: user.email,
      phone: typeof user.phone === "string" ? user.phone : null,
      role,
      accountStatus,
      academicsAccessStatus: accountStatus === "ACTIVE" ? "ACTIVE" : "INACTIVE",
      campuses: [],
      campusDisplay: "Not assigned",
      canEdit: false,
      canDelete: false,
      canToggleStatus: false,
      statusAction: null,
      invitationStatus: accountStatus === "ACTIVE" ? "Active" : "Inactive",
      invitationLifecycleStatus: "STATUS_UNAVAILABLE",
      invitationLifecycleLabel: "Invitation status unavailable",
      invitedAt: null,
      acceptedAt: null,
      canResendInvitation: false,
      scopes: scopeByRole.get(row.id) ?? [],
    });
  }

  const uniqueUserIds = [...new Set(pending.map((member) => member.userId))];
  const service = createServiceRoleClient();
  const [latestAudits, campusesByUser, protectedAdminIds, moduleAccessRes] = await Promise.all([
    loadLatestStaffInviteAudits(institutionId, uniqueUserIds),
    loadAssignedCampusesByUser(institutionId, uniqueUserIds),
    loadProtectedAdminUserIds(institutionId, uniqueUserIds),
    uniqueUserIds.length
      ? service
          .from("user_module_access")
          .select("user_id, status")
          .eq("institution_id", institutionId)
          .eq("module", "ACADEMICS")
          .in("user_id", uniqueUserIds)
      : Promise.resolve({ data: [] as Array<{ user_id: string; status: string }>, error: null }),
  ]);

  const academicsAccessByUser = new Map<string, "ACTIVE" | "INACTIVE">();
  for (const row of moduleAccessRes.data ?? []) {
    academicsAccessByUser.set(
      String(row.user_id),
      row.status === "ACTIVE" ? "ACTIVE" : "INACTIVE",
    );
  }

  const authProbes = new Map<string, AuthInvitationProbe>();
  const PROBE_CHUNK = 5;
  for (let i = 0; i < uniqueUserIds.length; i += PROBE_CHUNK) {
    const batchIds = uniqueUserIds.slice(i, i + PROBE_CHUNK);
    const results = await Promise.all(
      batchIds.map(async (id) => [id, await probeAuthInvitationState(id)] as const),
    );
    for (const [id, probe] of results) {
      authProbes.set(id, probe);
    }
  }

  for (const member of pending) {
    const assignedCampuses = campusesByUser.get(member.userId) ?? [];
    member.campuses = assignedCampuses.map(({ id, code, name }) => ({ id, code, name }));
    member.campusDisplay = formatAssignedCampusNames(assignedCampuses);

    const academicsAccessStatus: "ACTIVE" | "INACTIVE" =
      member.accountStatus !== "ACTIVE"
        ? "INACTIVE"
        : (academicsAccessByUser.get(member.userId) ?? "ACTIVE");
    member.academicsAccessStatus = academicsAccessStatus;

    const actionState = resolveAcademicsStaffActionState({
      actorUserId: session.user.id,
      targetUserId: member.userId,
      accountStatus: member.accountStatus,
      academicsAccessStatus,
      targetIsProtectedAdmin: protectedAdminIds.has(member.userId),
    });
    member.canEdit = actionState.canEdit;
    member.canDelete = actionState.canDelete;
    member.canToggleStatus = actionState.canToggleStatus;
    member.statusAction = actionState.statusAction;

    const probe = authProbes.get(member.userId) ?? {
      authLookupOk: false,
      invitedAt: null,
      emailConfirmedAt: null,
      lastSignInAt: null,
    };
    const effectiveAccountStatus: AcademicsTeamMember["accountStatus"] =
      member.accountStatus === "SUSPENDED"
        ? "SUSPENDED"
        : member.accountStatus === "INACTIVE" || academicsAccessStatus === "INACTIVE"
          ? "INACTIVE"
          : "ACTIVE";
    const derived = deriveAcademicsInvitationStatus({
      accountStatus: effectiveAccountStatus,
      authLookupOk: probe.authLookupOk,
      invitedAt: probe.invitedAt,
      emailConfirmedAt: probe.emailConfirmedAt,
      lastSignInAt: probe.lastSignInAt,
      latestInviteAudit: latestAudits.get(member.userId) ?? null,
    });
    member.invitationLifecycleStatus = derived.lifecycleStatus;
    member.invitationLifecycleLabel = derived.lifecycleLabel;
    member.invitedAt = derived.invitedAt;
    member.acceptedAt = derived.acceptedAt;
    member.canResendInvitation = derived.canResendInvitation;
    member.invitationStatus = legacyInvitationStatus(
      effectiveAccountStatus,
      derived.lifecycleStatus,
    );
  }

  return pending.sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export async function resendAcademicsStaffInvitation(input: { userId: string }) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const actorCampusId = await resolveActorCampusId();
  await assertUserOnActorCampus(input.userId, actorCampusId);

  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(session.user.id, service);
  if (!(await isUserDataClassVisibleToActor(scopeCtx, input.userId, service, session.user.id))) {
    throw new AppError(
      "FORBIDDEN",
      "This account belongs to a protected scope outside your data scope and cannot be modified here.",
    );
  }

  const { data: user, error: userError } = await service
    .from("users")
    .select("id, full_name, email, status, institution_id")
    .eq("id", input.userId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (userError) throw new AppError("INTERNAL_ERROR");
  if (!user) throw new AppError("NOT_FOUND", "Staff member not found.");
  if (user.status !== "ACTIVE") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Activate this user account before resending an invitation.",
    );
  }

  const [roleRowsRes, probe, latestAudits] = await Promise.all([
    service
      .from("roles")
      .select("id, code")
      .in("code", [...ACADEMICS_STAFF_INVITE_ROLES]),
    probeAuthInvitationState(user.id),
    loadLatestStaffInviteAudits(session.user.institution_id, [user.id]),
  ]);
  const roleIds = (roleRowsRes.data ?? []).map((row) => row.id);
  const { data: activeStaffRole } = roleIds.length
    ? await service
        .from("user_roles")
        .select("id, role_id")
        .eq("user_id", user.id)
        .in("role_id", roleIds)
        .eq("status", "ACTIVE")
        .limit(1)
        .maybeSingle()
    : { data: null };
  if (!activeStaffRole) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This user does not have an active Academics staff role.",
    );
  }

  const latestAudit = latestAudits.get(user.id) ?? null;
  const derived = deriveAcademicsInvitationStatus({
    accountStatus: "ACTIVE",
    authLookupOk: probe.authLookupOk,
    invitedAt: probe.invitedAt,
    emailConfirmedAt: probe.emailConfirmedAt,
    lastSignInAt: probe.lastSignInAt,
    latestInviteAudit: latestAudit,
  });

  if (
    derived.lifecycleStatus === "INVITATION_ACCEPTED" ||
    derived.lifecycleStatus === "EXISTING_ACCOUNT_GRANTED"
  ) {
    throw new AppError(
      "CONFLICT",
      "This staff member has already activated their account. No invitation resend is needed.",
    );
  }

  if (latestAudit?.createdAt && !latestAudit.failed) {
    const elapsed = Date.now() - Date.parse(latestAudit.createdAt);
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < STAFF_INVITE_RESEND_COOLDOWN_MS) {
      throw new AppError(
        "RATE_LIMITED",
        "An invitation was sent recently. Please wait a few minutes before resending.",
      );
    }
  }

  try {
    await sendStaffActivationInviteEmail({
      userId: user.id,
      email: String(user.email).trim().toLowerCase(),
      fullName: String(user.full_name || user.email),
      inviteRedirectModule: "ACADEMICS",
    });
  } catch (error) {
    await writeAuditLog({
      institutionId: session.user.institution_id,
      actorUserId: session.user.id,
      actorRole: "MODULE_ADMIN",
      action: "ACADEMICS_STAFF_INVITATION_RESENT",
      entityType: "USER",
      entityId: user.id,
      after: {
        delivery: "FAILED",
        failed: true,
        mailEvent: ACADEMICS_STAFF_INVITATION_MAIL_EVENT,
      },
    });
    throw error;
  }

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "MODULE_ADMIN",
    action: "ACADEMICS_STAFF_INVITATION_RESENT",
    entityType: "USER",
    entityId: user.id,
    after: {
      delivery: "INVITE_SENT",
      failed: false,
      mailEvent: ACADEMICS_STAFF_INVITATION_MAIL_EVENT,
    },
  });
}

export async function setAcademicsStaffStatus(input: {
  userId: string;
  status: "ACTIVE" | "INACTIVE";
}) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const actorCampusId = await resolveActorCampusId();
  await assertUserOnActorCampus(input.userId, actorCampusId);

  if (input.userId === session.user.id) {
    throw new AppError(
      "VALIDATION_ERROR",
      "You cannot enable or disable your own account from Academics Staff Access.",
    );
  }

  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(session.user.id, service);
  if (!(await isUserDataClassVisibleToActor(scopeCtx, input.userId, service, session.user.id))) {
    throw new AppError(
      "FORBIDDEN",
      "This account belongs to a protected scope outside your data scope and cannot be modified here.",
    );
  }

  const protectedIds = await loadProtectedAdminUserIds(session.user.institution_id, [
    input.userId,
  ]);
  if (protectedIds.has(input.userId)) {
    throw new AppError(
      "FORBIDDEN",
      "Administrator accounts cannot be modified from Academics Staff Access.",
    );
  }

  const { data: user, error: userError } = await service
    .from("users")
    .select("id, status")
    .eq("id", input.userId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (userError) throw new AppError("INTERNAL_ERROR");
  if (!user) throw new AppError("NOT_FOUND", "User not found.");

  if (user.status === "SUSPENDED") {
    throw new AppError(
      "FORBIDDEN",
      "Suspended accounts cannot be enabled or disabled from Academics Staff Access.",
    );
  }
  if (input.status === "ACTIVE" && user.status !== "ACTIVE") {
    throw new AppError(
      "FORBIDDEN",
      "This account is disabled at the platform level and cannot be re-enabled from Academics.",
    );
  }

  const [{ data: roleRows }, { data: existingAccess, error: accessLookupError }] = await Promise.all([
    service
      .from("roles")
      .select("id")
      .in("code", [...ACADEMICS_STAFF_INVITE_ROLES]),
    service
      .from("user_module_access")
      .select("id, status")
      .eq("institution_id", session.user.institution_id)
      .eq("user_id", input.userId)
      .eq("module", "ACADEMICS")
      .maybeSingle(),
  ]);
  if (accessLookupError) throw new AppError("INTERNAL_ERROR");

  const staffRoleIds = (roleRows ?? []).map((row) => row.id);
  const { data: activeStaffRole } = staffRoleIds.length
    ? await service
        .from("user_roles")
        .select("id")
        .eq("user_id", input.userId)
        .in("role_id", staffRoleIds)
        .eq("status", "ACTIVE")
        .limit(1)
        .maybeSingle()
    : { data: null };
  if (!activeStaffRole) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This user does not have an active Academics staff role.",
    );
  }

  const previousModuleStatus = existingAccess?.status ?? "ACTIVE";
  if (input.status === "ACTIVE") {
    // Enable restores ONLY previously authorized Academics module access — never creates new grants.
    if (!existingAccess) {
      throw new AppError(
        "VALIDATION_ERROR",
        "No prior Academics module access record exists to re-enable.",
      );
    }
    const { error: updateAccessError } = await service
      .from("user_module_access")
      .update({ status: "ACTIVE", granted_by: session.user.id })
      .eq("id", existingAccess.id)
      .eq("institution_id", session.user.institution_id);
    if (updateAccessError) throw new AppError("INTERNAL_ERROR");
  } else {
    // Disable is strictly module-scoped (ACADEMICS only) — never touches public.users.status,
    // auth.users, active sessions, Admissions, or Placements access.
    const { error: disableAccessError } = await service
      .from("user_module_access")
      .upsert(
        {
          institution_id: session.user.institution_id,
          user_id: input.userId,
          module: "ACADEMICS",
          status: "INACTIVE",
          granted_by: session.user.id,
        },
        { onConflict: "user_id,module" },
      );
    if (disableAccessError) throw new AppError("INTERNAL_ERROR");
  }

  await service
    .from("faculty_profiles")
    .update({
      status: input.status === "ACTIVE" ? "ACTIVE" : "INACTIVE",
      updated_by: session.user.id,
    })
    .eq("user_id", input.userId)
    .eq("institution_id", session.user.institution_id);

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "MODULE_ADMIN",
    action: input.status === "ACTIVE" ? "ACADEMICS_STAFF_ENABLED" : "ACADEMICS_STAFF_DISABLED",
    entityType: "USER",
    entityId: input.userId,
    before: { module: "ACADEMICS", status: previousModuleStatus },
    after: { module: "ACADEMICS", status: input.status },
    metadata: { module: "ACADEMICS", scope: "MODULE_SCOPED" },
  });
}

export async function updateAcademicsStaffMember(input: {
  userId: string;
  fullName: string;
  phone?: string | null;
}) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const actorCampusId = await resolveActorCampusId();
  await assertUserOnActorCampus(input.userId, actorCampusId);

  if (input.userId === session.user.id) {
    throw new AppError(
      "VALIDATION_ERROR",
      "You cannot edit your own account from Academics Staff Access.",
    );
  }

  const fullName = String(input.fullName ?? "").trim();
  const phone = input.phone == null ? null : String(input.phone).trim() || null;
  if (fullName.length < 2 || fullName.length > 120) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid full name (2 to 120 characters).");
  }
  if (phone && phone.length > 30) {
    throw new AppError("VALIDATION_ERROR", "Phone number must be 30 characters or fewer.");
  }

  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(session.user.id, service);
  if (!(await isUserDataClassVisibleToActor(scopeCtx, input.userId, service, session.user.id))) {
    throw new AppError(
      "FORBIDDEN",
      "This account belongs to a protected scope outside your data scope and cannot be modified here.",
    );
  }

  const protectedIds = await loadProtectedAdminUserIds(session.user.institution_id, [
    input.userId,
  ]);
  if (protectedIds.has(input.userId)) {
    throw new AppError(
      "FORBIDDEN",
      "Administrator accounts cannot be edited from Academics Staff Access.",
    );
  }

  const { data: user, error: userError } = await service
    .from("users")
    .select("id, full_name, phone, status")
    .eq("id", input.userId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (userError) throw new AppError("INTERNAL_ERROR");
  if (!user) throw new AppError("NOT_FOUND", "User not found.");

  const { error: updateUserError } = await service
    .from("users")
    .update({
      full_name: fullName,
      phone,
    })
    .eq("id", input.userId)
    .eq("institution_id", session.user.institution_id);
  if (updateUserError) throw new AppError("INTERNAL_ERROR");

  await service
    .from("faculty_profiles")
    .update({
      full_name: fullName,
      phone,
      updated_by: session.user.id,
    })
    .eq("user_id", input.userId)
    .eq("institution_id", session.user.institution_id);

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "MODULE_ADMIN",
    action: "ACADEMICS_STAFF_UPDATED",
    entityType: "USER",
    entityId: input.userId,
    before: { full_name: user.full_name, phone: user.phone ?? null },
    after: { full_name: fullName, phone },
    metadata: { module: "ACADEMICS" },
  });
}

export async function removeAcademicsStaffMember(input: {
  userId: string;
  reason: string;
}) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const actorCampusId = await resolveActorCampusId();
  await assertUserOnActorCampus(input.userId, actorCampusId);

  if (input.userId === session.user.id) {
    throw new AppError(
      "VALIDATION_ERROR",
      "You cannot remove your own account from Academics Staff Access.",
    );
  }

  const reason = String(input.reason ?? "").trim();
  if (reason.length < 3 || reason.length > 300) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Provide a short reason (at least 3 characters) before removing Academics staff access.",
    );
  }

  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(session.user.id, service);
  if (!(await isUserDataClassVisibleToActor(scopeCtx, input.userId, service, session.user.id))) {
    throw new AppError(
      "FORBIDDEN",
      "This account belongs to a protected scope outside your data scope and cannot be modified here.",
    );
  }

  const protectedIds = await loadProtectedAdminUserIds(session.user.institution_id, [
    input.userId,
  ]);
  if (protectedIds.has(input.userId)) {
    throw new AppError(
      "FORBIDDEN",
      "Administrator accounts cannot be removed from Academics Staff Access.",
    );
  }

  const { data: roleRows, error: roleLookupError } = await service
    .from("roles")
    .select("id, code")
    .in("code", [...ACADEMICS_STAFF_INVITE_ROLES]);
  if (roleLookupError) throw new AppError("INTERNAL_ERROR");
  const staffRoleIds = (roleRows ?? []).map((row) => row.id);
  if (!staffRoleIds.length) {
    throw new AppError("INTERNAL_ERROR", "Required Academics roles are missing.");
  }

  const { data: activeRoles, error: activeRoleError } = await service
    .from("user_roles")
    .select("id, role_id")
    .eq("user_id", input.userId)
    .in("role_id", staffRoleIds)
    .eq("status", "ACTIVE");
  if (activeRoleError) throw new AppError("INTERNAL_ERROR");
  if (!activeRoles || activeRoles.length === 0) {
    throw new AppError(
      "NOT_FOUND",
      "No active Academics staff role was found for this user.",
    );
  }

  // Safe module-scoped soft removal: deactivates ONLY Academics staff roles,
  // ACADEMICS module access, and faculty_profiles status. Never deletes auth.users,
  // public.users, historical academic records, campus assignments, or Admissions/Placements access.
  const { error: deactivateRolesError } = await service
    .from("user_roles")
    .update({ status: "INACTIVE" })
    .eq("user_id", input.userId)
    .in("role_id", staffRoleIds)
    .eq("status", "ACTIVE");
  if (deactivateRolesError) throw new AppError("INTERNAL_ERROR");

  const { error: revokeAccessError } = await service
    .from("user_module_access")
    .upsert(
      {
        institution_id: session.user.institution_id,
        user_id: input.userId,
        module: "ACADEMICS",
        status: "INACTIVE",
        granted_by: session.user.id,
      },
      { onConflict: "user_id,module" },
    );
  if (revokeAccessError) throw new AppError("INTERNAL_ERROR");

  await service
    .from("faculty_profiles")
    .update({
      status: "INACTIVE",
      updated_by: session.user.id,
    })
    .eq("user_id", input.userId)
    .eq("institution_id", session.user.institution_id);

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "MODULE_ADMIN",
    action: "ACADEMICS_STAFF_REMOVED",
    entityType: "USER",
    entityId: input.userId,
    reason,
    before: {
      module: "ACADEMICS",
      active_role_count: activeRoles.length,
    },
    after: {
      module: "ACADEMICS",
      status: "INACTIVE",
      preserved_shared_identity: true,
    },
    metadata: {
      module: "ACADEMICS",
      scope: "MODULE_SCOPED_SOFT_REMOVAL",
    },
  });
}
