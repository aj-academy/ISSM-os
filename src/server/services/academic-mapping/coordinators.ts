import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { isUserDataClassVisibleToActor, loadActorScopeContext } from "@/server/identity/service-scope";
import { grantInheritedCampusAccess, resolveActorCampusId } from "@/server/services/campuses/access";
import {
  provisionAuthUser,
  syncAppUserStatus,
} from "@/server/services/user-provisioning/provision";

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
    .select("user_id")
    .eq("campus_id", actorCampusId)
    .eq("status", "ACTIVE");
  if (error) throw new AppError("INTERNAL_ERROR");
  return new Set((data ?? []).map((row) => row.user_id as string));
}

/**
 * Academics Module Admin provisions Faculty Coordinator (platform role + Academics access).
 * Does not create Faculty profiles or Admissions/Placements roles.
 */
export async function provisionFacultyCoordinator(input: {
  fullName: string;
  email: string;
  phone?: string | null;
}) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (!fullName) throw new AppError("VALIDATION_ERROR", "Full name is required.");
  if (!email || !email.includes("@")) {
    throw new AppError("VALIDATION_ERROR", "A valid email is required.");
  }

  const actorCampusId = await resolveActorCampusId();
  rejectForeignClientCampus(actorCampusId, input);
  const institutionId = session.user.institution_id;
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
  const authUser = await provisionAuthUser({
    email,
    fullName,
    institutionId,
    role: "FACULTY_COORDINATOR",
    actorUserId: session.user.id,
  });
  await syncAppUserStatus({
    userId: authUser.id,
    institutionId,
    status: "ACTIVE",
    fullName,
    phone: input.phone ?? null,
  });
  await grantInheritedCampusAccess(authUser.id, "ACADEMICS");

  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: "MODULE_ADMIN",
    action: "USER_ROLE_ASSIGNED",
    entityType: "USER",
    entityId: authUser.id,
    after: { role: "FACULTY_COORDINATOR" },
  });

  return {
    userId: authUser.id,
    email: authUser.email,
    fullName,
    reused: authUser.reused,
    provisioned: authUser.provisioned,
  };
}

/** Active users on the actor campus who are not already Faculty Coordinators. */
export async function listFacultyCoordinatorCandidates() {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const actorCampusId = await resolveActorCampusId();
  const campusUserIds = await activeCampusUserIds(actorCampusId);
  const supabase = await createAuthenticatedServerClient();
  const { data: roleRow } = await supabase
    .from("roles")
    .select("id")
    .eq("code", "FACULTY_COORDINATOR")
    .maybeSingle();
  const existingIds = new Set<string>();
  if (roleRow) {
    const { data: existing } = await supabase
      .from("user_roles")
      .select("user_id")
      .eq("role_id", roleRow.id)
      .eq("status", "ACTIVE");
    for (const row of existing ?? []) existingIds.add(row.user_id);
  }

  const { data: users, error } = await supabase
    .from("users")
    .select("id, full_name, email, status")
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("full_name", { ascending: true })
    .limit(200);
  if (error) throw new AppError("INTERNAL_ERROR");

  return (users ?? []).filter((row) => !existingIds.has(row.id) && campusUserIds.has(row.id));
}

export async function assignFacultyCoordinatorToExistingUser(userId: string) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data: user, error } = await supabase
    .from("users")
    .select("id, full_name, email, institution_id, status")
    .eq("id", userId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!user) throw new AppError("NOT_FOUND", "User not found.");
  if (user.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Only active users can be assigned as Faculty Coordinator.");
  }
  const actorCampusId = await resolveActorCampusId();
  await assertCanInheritCampus(user.id, actorCampusId);

  const authUser = await provisionAuthUser({
    email: user.email,
    fullName: user.full_name,
    institutionId: session.user.institution_id,
    role: "FACULTY_COORDINATOR",
    actorUserId: session.user.id,
    existingUserId: user.id,
  });
  await grantInheritedCampusAccess(authUser.id, "ACADEMICS");

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "MODULE_ADMIN",
    action: "USER_ROLE_ASSIGNED",
    entityType: "USER",
    entityId: authUser.id,
    after: { role: "FACULTY_COORDINATOR" },
  });
  return { userId: authUser.id, email: authUser.email, fullName: user.full_name };
}
