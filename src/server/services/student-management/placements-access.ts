import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePeople } from "@/server/authz/people";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import type { RoleCode } from "@/types/roles";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ActivateStudentPlacementsResult = {
  studentProfileId: string;
  userId: string;
  alreadyActivated: boolean;
  status: "ACTIVATED";
  message: string;
};

/**
 * Batch-load which student user IDs currently have ACTIVE Placements module access.
 * Single bounded query — zero N+1 lookups.
 */
export async function loadStudentPlacementsActivationSet(
  institutionId: string,
  userIds: string[],
): Promise<Set<string>> {
  const active = new Set<string>();
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0 || !isServiceRoleConfigured()) {
    return active;
  }
  const service = createServiceRoleClient({ requestTimeoutMs: 6_000 });
  const { data, error } = await service
    .from("user_module_access")
    .select("user_id")
    .eq("institution_id", institutionId)
    .eq("module", "PLACEMENTS")
    .eq("status", "ACTIVE")
    .in("user_id", uniqueIds);
  if (error) {
    logger.warn("Batch Placements access lookup failed", { code: error.code });
    return active;
  }
  for (const row of data ?? []) {
    if (row.user_id) active.add(String(row.user_id));
  }
  return active;
}

/**
 * OWNER-CONFIRMED OPTION A: "Move to Placements" activates Placements module access ONLY.
 * - Reuses existing student profile, login identity, and academic enrolment.
 * - Ensures linked placement_student_identities row exists (id = student_profile_id).
 * - Grants PLACEMENTS module access + STUDENT role while retaining ACADEMICS access.
 * - Strictly idempotent: repeated calls never duplicate accounts, profiles, or identities.
 */
export async function activateStudentPlacementsAccess(
  rawStudentProfileId: unknown,
): Promise<ActivateStudentPlacementsResult> {
  if (!isPublicSupabaseConfigured() || !isServiceRoleConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Placements activation service is not configured.");
  }

  const studentProfileId = String(rawStudentProfileId ?? "").trim();
  if (!UUID_REGEX.test(studentProfileId)) {
    throw new AppError("VALIDATION_ERROR", "Invalid student identifier.");
  }

  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);

  let actorCampusId: string | null = null;
  try {
    actorCampusId = await resolveActorCampusIdForSession(session);
  } catch {
    actorCampusId = null;
  }

  // Load via authenticated RLS client so institution, campus, and REAL/TEST isolation are strictly enforced.
  const supabase = await createAuthenticatedServerClient();
  let studentQuery = supabase
    .from("student_profiles")
    .select("id, institution_id, user_id, register_number, full_name, status, current_campus_id")
    .eq("institution_id", session.user.institution_id)
    .eq("id", studentProfileId);
  if (actorCampusId) {
    studentQuery = studentQuery.eq("current_campus_id", actorCampusId);
  }

  const { data: student, error: studentError } = await studentQuery.maybeSingle();
  if (studentError) {
    logger.error("Student lookup failed during Placements activation", { code: studentError.code });
    throw new AppError("INTERNAL_ERROR", "Student record could not be verified.");
  }
  if (!student) {
    throw new AppError(
      "FORBIDDEN",
      "You are not authorized to activate Placements access for this student.",
    );
  }
  if (student.status !== "ACTIVE") {
    throw new AppError(
      "CONFLICT",
      "Only active students can have Placements access activated.",
    );
  }

  const institutionId = session.user.institution_id;
  const userId = String(student.user_id);
  const service = createServiceRoleClient({ requestTimeoutMs: 10_000 });

  const [existingAccessRes, moduleRes, roleRes] = await Promise.all([
    service
      .from("user_module_access")
      .select("status")
      .eq("institution_id", institutionId)
      .eq("user_id", userId)
      .eq("module", "PLACEMENTS")
      .maybeSingle(),
    service.from("modules").select("id").eq("code", "PLACEMENTS").maybeSingle(),
    service.from("roles").select("id").eq("code", "STUDENT").maybeSingle(),
  ]);

  const moduleId = moduleRes.data?.id ? String(moduleRes.data.id) : null;
  const roleId = roleRes.data?.id ? String(roleRes.data.id) : null;
  if (moduleRes.error || roleRes.error || !moduleId || !roleId) {
    throw new AppError("INTERNAL_ERROR", "Placements student module configuration is missing.");
  }

  const alreadyActivated = existingAccessRes.data?.status === "ACTIVE";

  // 1. Ensure linked placement_student_identities row (id = student_profile_id) idempotently.
  const { error: identityError } = await service.from("placement_student_identities").upsert(
    {
      id: studentProfileId,
      institution_id: institutionId,
      student_profile_id: studentProfileId,
    },
    { onConflict: "student_profile_id", ignoreDuplicates: true },
  );
  if (identityError) {
    logger.error("placement_student_identities upsert failed", { code: identityError.code });
    throw new AppError("INTERNAL_ERROR", "Placement student identity could not be initialized.");
  }

  // 2. Grant PLACEMENTS module access + ensure ACADEMICS remains ACTIVE + module role + global STUDENT role.
  const [accessUpsert, moduleRoleUpsert, userRoleUpsert] = await Promise.all([
    service.from("user_module_access").upsert(
      [
        {
          institution_id: institutionId,
          user_id: userId,
          module: "ACADEMICS",
          status: "ACTIVE",
          granted_by: session.user.id,
        },
        {
          institution_id: institutionId,
          user_id: userId,
          module: "PLACEMENTS",
          status: "ACTIVE",
          granted_by: session.user.id,
        },
      ],
      { onConflict: "user_id,module" },
    ),
    service.from("user_module_roles").upsert(
      {
        institution_id: institutionId,
        user_id: userId,
        module_id: moduleId,
        role_id: roleId,
        status: "ACTIVE",
        assigned_by: session.user.id,
      },
      { onConflict: "user_id,module_id,role_id" },
    ),
    service.from("user_roles").upsert(
      {
        user_id: userId,
        role_id: roleId,
        status: "ACTIVE",
        assigned_by: session.user.id,
      },
      { onConflict: "user_id,role_id" },
    ),
  ]);

  if (accessUpsert.error || moduleRoleUpsert.error || userRoleUpsert.error) {
    logger.error("Placements module access grant failed", {
      accessCode: accessUpsert.error?.code,
      moduleRoleCode: moduleRoleUpsert.error?.code,
      userRoleCode: userRoleUpsert.error?.code,
    });
    throw new AppError("INTERNAL_ERROR", "Placements module access could not be activated.");
  }

  if (!alreadyActivated) {
    const actorRole = (session.roles[0] ?? "MODULE_ADMIN") as RoleCode;
    await writeAuditLog({
      institutionId,
      actorUserId: session.user.id,
      actorRole,
      action: "STUDENT_PLACEMENTS_ACCESS_ACTIVATED",
      entityType: "STUDENT_PROFILE",
      entityId: studentProfileId,
      after: {
        user_id: userId,
        register_number: student.register_number,
        module: "PLACEMENTS",
      },
    });
  }

  return {
    studentProfileId,
    userId,
    alreadyActivated,
    status: "ACTIVATED",
    message: alreadyActivated
      ? "Placements access is already activated for this student."
      : "Placements access activated. The student can now switch between Academics and Placements.",
  };
}
