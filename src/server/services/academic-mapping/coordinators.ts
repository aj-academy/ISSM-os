import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  provisionAuthUser,
  syncAppUserStatus,
} from "@/server/services/user-provisioning/provision";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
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

  const institutionId = session.user.institution_id;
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

/** List institution users who can be assigned Faculty Coordinator (active, not already coordinators). */
export async function listFacultyCoordinatorCandidates() {
  requireConfigured();
  const session = await requireAcademicAdmin();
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

  return (users ?? []).filter((row) => !existingIds.has(row.id));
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

  const authUser = await provisionAuthUser({
    email: user.email,
    fullName: user.full_name,
    institutionId: session.user.institution_id,
    role: "FACULTY_COORDINATOR",
    actorUserId: session.user.id,
    existingUserId: user.id,
  });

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
