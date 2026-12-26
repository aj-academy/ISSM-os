import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { isCampusMembershipCurrentlyEffective } from "@/server/services/campuses/session-campus-prefetch";
import { grantInheritedCampusAccess, resolveActorCampusId } from "@/server/services/campuses/access";
import { requireModuleAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { isUserDataClassVisibleToActor, loadActorScopeContext } from "@/server/identity/service-scope";
import { maybeSendInstitutionStaffWelcomeEmail } from "@/server/services/email/institution-welcome";
import {
  ensureAuthAppUser,
  syncAppUserStatus,
} from "@/server/services/user-provisioning/provision";

export type PlacementTeamMember = {
  user_id: string;
  full_name: string;
  email: string;
  /** Account status from users.status (ACTIVE / INACTIVE / …). */
  status: string;
  role: "PLACEMENT_COORDINATOR";
  /** Campus copied from the Placement Head. Not an awarding university. */
  assigned_scope: string;
  /** Derived from account status for Team UI. */
  invitation_status: "Active" | "Inactive" | "Pending";
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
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

async function assertCanInheritCampus(userId: string, actorCampusId: string) {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("user_campus_access")
    .select("campus_id, effective_from, effective_to")
    .eq("user_id", userId)
    .eq("status", "ACTIVE");
  if (error) throw new AppError("INTERNAL_ERROR");
  const nowMs = Date.now();
  const rows = (data ?? []).filter((row) =>
    isCampusMembershipCurrentlyEffective(
      row as { effective_from?: string | null; effective_to?: string | null },
      nowMs,
    ),
  );
  const campusIds = [...new Set(rows.map((row) => row.campus_id as string).filter(Boolean))];
  if (campusIds.includes(actorCampusId)) {
    return;
  }
  if (campusIds.length > 1) {
    throw new AppError("FORBIDDEN", "Campus access is ambiguous and cannot be used.");
  }
  const campusId = campusIds[0];
  if (campusId && campusId !== actorCampusId) {
    throw new AppError("FORBIDDEN", "You cannot assign a user to another campus.");
  }
}

async function findUserIdByEmail(institutionId: string, email: string) {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("users")
    .select("id, email")
    .eq("institution_id", institutionId)
    .ilike("email", email)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return data?.id as string | undefined;
}

async function activeCampusUserIds(actorCampusId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("user_campus_access")
    .select("user_id, effective_from, effective_to")
    .eq("campus_id", actorCampusId)
    .eq("status", "ACTIVE");
  if (error) throw new AppError("INTERNAL_ERROR");
  const nowMs = Date.now();
  return new Set(
    (data ?? [])
      .filter((row) =>
        isCampusMembershipCurrentlyEffective(
          row as { effective_from?: string | null; effective_to?: string | null },
          nowMs,
        ),
      )
      .map((row) => row.user_id as string),
  );
}

async function resolvePlacementIds() {
  const supabase = createServiceRoleClient();
  const [{ data: moduleRow }, { data: roleRow }] = await Promise.all([
    supabase.from("modules").select("id").eq("code", "PLACEMENTS").maybeSingle(),
    supabase.from("roles").select("id").eq("code", "PLACEMENT_COORDINATOR").maybeSingle(),
  ]);
  if (!moduleRow?.id || !roleRow?.id) {
    throw new AppError("INTERNAL_ERROR", "Placement role catalogue is incomplete.");
  }
  return { moduleId: moduleRow.id as string, roleId: roleRow.id as string };
}

function invitationStatusFromAccount(status: string): PlacementTeamMember["invitation_status"] {
  if (status === "ACTIVE") return "Active";
  if (status === "INVITED" || status === "PENDING") return "Pending";
  return "Inactive";
}

/**
 * Placement Head (MODULE_ADMIN) lists Placement Coordinators for the institution.
 *
 * IMPORTANT: user_module_roles has two FKs to users (user_id, assigned_by).
 * The embed MUST disambiguate with users!user_module_roles_user_id_fkey or PostgREST
 * returns PGRST201 and the Team page fails with INTERNAL_ERROR.
 */
export async function listPlacementCoordinators(): Promise<PlacementTeamMember[]> {
  requireConfigured();
  const session = await requireModuleAdmin("PLACEMENTS");
  const actorCampusId = await resolveActorCampusId();
  const campusUserIds = await activeCampusUserIds(actorCampusId);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("user_module_roles")
    .select(
      "user_id, status, users!user_module_roles_user_id_fkey!inner(full_name, email, status, institution_id), modules!inner(code), roles!inner(code)",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE");
  if (error) {
    logger.error("Failed to list placement coordinators", {
      code: error.code,
      message: error.message,
    });
    throw new AppError("INTERNAL_ERROR", "Placement team could not be loaded.");
  }

  const rows: PlacementTeamMember[] = [];
  for (const row of data ?? []) {
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (!user || !moduleRow || !role) continue;
    if (moduleRow.code !== "PLACEMENTS" || role.code !== "PLACEMENT_COORDINATOR") continue;
    if (String(user.institution_id) !== session.user.institution_id) continue;
    if (!campusUserIds.has(row.user_id)) continue;
    const accountStatus = String(user.status ?? "");
    rows.push({
      user_id: row.user_id,
      full_name: String(user.full_name ?? ""),
      email: String(user.email ?? ""),
      status: accountStatus,
      role: "PLACEMENT_COORDINATOR",
      assigned_scope: "Campus — Placements",
      invitation_status: invitationStatusFromAccount(accountStatus),
    });
  }
  return rows.sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export async function listPlacementCoordinatorCandidates() {
  requireConfigured();
  const session = await requireModuleAdmin("PLACEMENTS");
  const actorCampusId = await resolveActorCampusId();
  const campusUserIds = await activeCampusUserIds(actorCampusId);
  const members = await listPlacementCoordinators();
  const existing = new Set(members.map((row) => row.user_id));
  const supabase = await createAuthenticatedServerClient();
  const { data: users, error } = await supabase
    .from("users")
    .select("id, full_name, email, status")
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("full_name", { ascending: true })
    .limit(200);
  if (error) throw new AppError("INTERNAL_ERROR");
  return (users ?? []).filter(
    (row) => !existing.has(row.id) && row.id !== session.user.id && campusUserIds.has(row.id),
  );
}

async function upsertPlacementCoordinator(input: {
  userId: string;
  institutionId: string;
  actorUserId: string;
}) {
  const { moduleId, roleId } = await resolvePlacementIds();
  const supabase = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(input.actorUserId, supabase);
  if (!(await isUserDataClassVisibleToActor(scopeCtx, input.userId, supabase, input.actorUserId))) {
    throw new AppError("FORBIDDEN", "This user is outside your data scope and cannot be modified here.");
  }

  const { error: accessError } = await supabase.from("user_module_access").upsert(
    {
      institution_id: input.institutionId,
      user_id: input.userId,
      module: "PLACEMENTS",
      status: "ACTIVE",
      granted_by: input.actorUserId,
    },
    { onConflict: "user_id,module" },
  );
  if (accessError) {
    logger.error("Placement module access grant failed", { code: accessError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const { error: roleError } = await supabase.from("user_module_roles").upsert(
    {
      institution_id: input.institutionId,
      user_id: input.userId,
      module_id: moduleId,
      role_id: roleId,
      status: "ACTIVE",
      assigned_by: input.actorUserId,
    },
    { onConflict: "user_id,module_id,role_id" },
  );
  if (roleError) {
    logger.error("Placement coordinator assign failed", { code: roleError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  // Mirror into user_roles for session.roles.includes checks.
  const { error: globalRoleError } = await supabase.from("user_roles").upsert(
    {
      user_id: input.userId,
      role_id: roleId,
      status: "ACTIVE",
      assigned_by: input.actorUserId,
    },
    { onConflict: "user_id,role_id" },
  );
  if (globalRoleError) {
    logger.error("Placement coordinator user_roles sync failed", { code: globalRoleError.code });
    throw new AppError("INTERNAL_ERROR");
  }
}

/**
 * Placement Head creates/assigns a Placement Coordinator.
 * Never promotes to Module Admin or platform super-admin roles.
 */
export async function assignPlacementCoordinator(input: {
  userId?: string;
  fullName?: string;
  email?: string;
  phone?: string | null;
}) {
  requireConfigured();
  const session = await requireModuleAdmin("PLACEMENTS");
  const actorCampusId = await resolveActorCampusId();
  rejectForeignClientCampus(actorCampusId, input);
  const institutionId = session.user.institution_id;

  let userId = input.userId?.trim() ?? "";
  let fullName = input.fullName?.trim() ?? "";
  let email = input.email?.trim().toLowerCase() ?? "";

  if (userId) {
    const supabase = await createAuthenticatedServerClient();
    const { data: user, error } = await supabase
      .from("users")
      .select("id, full_name, email, status")
      .eq("id", userId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (error) throw new AppError("INTERNAL_ERROR");
    if (!user) throw new AppError("NOT_FOUND", "User not found.");
    if (user.status !== "ACTIVE") {
      throw new AppError("VALIDATION_ERROR", "Only active users can join the Placement team.");
    }
    if (user.id === session.user.id) {
      throw new AppError("VALIDATION_ERROR", "You cannot assign yourself as Placement Coordinator.");
    }
    await assertCanInheritCampus(user.id, actorCampusId);
    fullName = user.full_name;
    email = user.email;
  } else {
    if (!fullName) throw new AppError("VALIDATION_ERROR", "Full name is required.");
    if (!email || !email.includes("@")) {
      throw new AppError("VALIDATION_ERROR", "A valid email is required.");
    }
    const existingUserId = await findUserIdByEmail(institutionId, email);
    if (existingUserId) {
      const scopeCtx = await loadActorScopeContext(session.user.id);
      if (!(await isUserDataClassVisibleToActor(scopeCtx, existingUserId, undefined, session.user.id))) {
        throw new AppError(
          "FORBIDDEN",
          "This email belongs to a protected account outside your data scope and cannot be assigned here.",
        );
      }
      await assertCanInheritCampus(existingUserId, actorCampusId);
    }
    const identity = await ensureAuthAppUser({
      email,
      fullName,
      institutionId,
      inviteRedirectModule: "PLACEMENTS",
    });
    userId = identity.id;
    await syncAppUserStatus({
      userId,
      institutionId,
      status: "ACTIVE",
      fullName,
      phone: input.phone ?? null,
    });
    if (identity.delivery === "INVITE_SENT") {
      await maybeSendInstitutionStaffWelcomeEmail({
        to: email,
        fullName,
        roleLabel: "Placement Coordinator",
        module: "PLACEMENTS",
        activationInviteSent: true,
        idempotencyKey: `staff-welcome:placements:${userId}:PLACEMENT_COORDINATOR`,
      });
    }
  }

  await grantInheritedCampusAccess(userId, "PLACEMENTS");
  await upsertPlacementCoordinator({
    userId,
    institutionId,
    actorUserId: session.user.id,
  });

  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: "MODULE_ADMIN",
    action: "PLACEMENT_COORDINATOR_ASSIGNED",
    entityType: "user_module_roles",
    entityId: userId,
    after: { role: "PLACEMENT_COORDINATOR", module: "PLACEMENTS" },
  });

  return { userId, fullName, email };
}

export async function revokePlacementCoordinator(userId: string) {
  requireConfigured();
  const session = await requireModuleAdmin("PLACEMENTS");
  if (userId === session.user.id) {
    throw new AppError("VALIDATION_ERROR", "You cannot revoke your own Placement Coordinator role here.");
  }
  const { moduleId, roleId } = await resolvePlacementIds();
  const supabase = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(session.user.id, supabase);
  if (!(await isUserDataClassVisibleToActor(scopeCtx, userId, supabase, session.user.id))) {
    throw new AppError("FORBIDDEN", "This user is outside your data scope and cannot be modified here.");
  }

  const { error } = await supabase
    .from("user_module_roles")
    .update({ status: "INACTIVE", updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("module_id", moduleId)
    .eq("role_id", roleId)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE");
  if (error) {
    logger.error("Placement coordinator revoke failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await supabase
    .from("user_roles")
    .update({ status: "INACTIVE" })
    .eq("user_id", userId)
    .eq("role_id", roleId)
    .eq("status", "ACTIVE");

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "MODULE_ADMIN",
    action: "PLACEMENT_COORDINATOR_REVOKED",
    entityType: "user_module_roles",
    entityId: userId,
    after: { role: "PLACEMENT_COORDINATOR", module: "PLACEMENTS", status: "INACTIVE" },
  });
}
