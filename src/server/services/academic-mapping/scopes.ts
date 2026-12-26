import "server-only";

import { assertScopeHierarchy } from "@/lib/academic/hierarchy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { coordinatorScopeInputSchema, zodFieldErrors } from "@/lib/validation/academic-mapping";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import { isCampusMembershipCurrentlyEffective } from "@/server/services/campuses/session-campus-prefetch";
import { loadPlacementRefs } from "@/server/services/academic-mapping/refs";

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

async function assertCoordinatorScopeCampus(input: {
  actorCampusId: string;
  userRoleId: string;
  batchId: string | null | undefined;
  sectionId: string | null | undefined;
}) {
  if (!input.batchId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Coordinator access must name a cohort on your campus.",
    );
  }
  const supabase = await createAuthenticatedServerClient();
  const service = createServiceRoleClient();
  const { data: role, error: roleError } = await service
    .from("user_roles")
    .select("id, user_id")
    .eq("id", input.userRoleId)
    .maybeSingle();
  if (roleError) throw new AppError("INTERNAL_ERROR");
  if (!role) throw new AppError("FORBIDDEN", "That coordinator is not on your campus.");

  const { data: accessRows, error: accessError } = await service
    .from("user_campus_access")
    .select("campus_id, effective_from, effective_to")
    .eq("user_id", role.user_id)
    .eq("campus_id", input.actorCampusId)
    .eq("status", "ACTIVE");
  if (accessError) throw new AppError("INTERNAL_ERROR");
  const hasEffectiveCampus = (accessRows ?? []).some(
    (row) =>
      row.campus_id === input.actorCampusId &&
      isCampusMembershipCurrentlyEffective(
        row as { effective_from?: string | null; effective_to?: string | null },
      ),
  );
  if (!hasEffectiveCampus) {
    throw new AppError("FORBIDDEN", "That coordinator is not on your campus.");
  }

  const { data: batch, error: batchError } = await supabase
    .from("batches")
    .select("id, campus_id")
    .eq("id", input.batchId)
    .maybeSingle();
  if (batchError) throw new AppError("INTERNAL_ERROR");
  if (!batch || batch.campus_id !== input.actorCampusId) {
    throw new AppError("FORBIDDEN", "That programme cohort belongs to another campus.");
  }

  if (input.sectionId) {
    const { data: section, error: sectionError } = await supabase
      .from("sections")
      .select("id, campus_id")
      .eq("id", input.sectionId)
      .maybeSingle();
    if (sectionError) throw new AppError("INTERNAL_ERROR");
    if (!section || section.campus_id !== input.actorCampusId) {
      throw new AppError("FORBIDDEN", "That section belongs to another campus.");
    }
  }
}

export async function listCoordinatorScopes() {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const actorCampusId = await resolveActorCampusId();
  const supabase = await createAuthenticatedServerClient();
  const { data: roles } = await supabase.from("roles").select("id").eq("code", "FACULTY_COORDINATOR").maybeSingle();
  if (!roles) return { coordinators: [], scopes: [] };
  const { data: userRoles } = await supabase
    .from("user_roles")
    .select("id, user_id, users!inner(id, full_name, email, institution_id)")
    .eq("role_id", roles.id)
    .eq("status", "ACTIVE");
  const scoped = (userRoles ?? []).filter((row) => {
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    return user?.institution_id === session.user.institution_id;
  });
  const { data: campusUsers, error: campusError } = await supabase
    .from("user_campus_access")
    .select("user_id")
    .eq("campus_id", actorCampusId)
    .eq("status", "ACTIVE");
  if (campusError) throw new AppError("INTERNAL_ERROR");
  const campusUserIds = new Set((campusUsers ?? []).map((row) => row.user_id as string));
  const onCampus = scoped.filter((row) => campusUserIds.has(row.user_id));
  const ids = onCampus.map((row) => row.id);
  const { data: batchRows, error: batchError } = await supabase
    .from("batches")
    .select("id")
    .eq("campus_id", actorCampusId);
  if (batchError) throw new AppError("INTERNAL_ERROR");
  const campusBatchIds = new Set((batchRows ?? []).map((row) => row.id as string));
  const { data: scopes } = ids.length
    ? await supabase
        .from("user_role_scopes")
        .select("id, user_role_id, programme_id, batch_id, semester_id, section_id")
        .in("user_role_id", ids)
    : { data: [] };
  return {
    coordinators: onCampus,
    scopes: (scopes ?? []).filter(
      (scope) => scope.batch_id != null && campusBatchIds.has(scope.batch_id),
    ),
  };
}

export async function assignCoordinatorScope(input: unknown) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const parsed = coordinatorScopeInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }

  const actorCampusId = await resolveActorCampusId();
  rejectForeignClientCampus(actorCampusId, input);
  const refs = await loadPlacementRefs(parsed.data);
  assertScopeHierarchy(session.user.institution_id, refs);
  await assertCoordinatorScopeCampus({
    actorCampusId,
    userRoleId: parsed.data.userRoleId,
    batchId: parsed.data.batchId,
    sectionId: parsed.data.sectionId,
  });

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("user_role_scopes")
    .insert({
      user_role_id: parsed.data.userRoleId,
      programme_id: parsed.data.programmeId,
      batch_id: parsed.data.batchId,
      semester_id: parsed.data.semesterId,
      section_id: parsed.data.sectionId,
    })
    .select("*")
    .single();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "COORDINATOR_SCOPE_ASSIGNED",
    entityType: "USER_ROLE_SCOPE",
    entityId: data.id,
    after: {
      programme_id: data.programme_id,
      batch_id: data.batch_id,
      semester_id: data.semester_id,
      section_id: data.section_id,
    },
  });
  return data;
}

export async function updateCoordinatorScope(id: string, input: unknown) {
  requireConfigured();
  const session = await requireAcademicAdmin();
  const parsed = coordinatorScopeInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const actorCampusId = await resolveActorCampusId();
  rejectForeignClientCampus(actorCampusId, input);
  const refs = await loadPlacementRefs(parsed.data);
  assertScopeHierarchy(session.user.institution_id, refs);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase.from("user_role_scopes").select("*").eq("id", id).maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
  if (before.user_role_id !== parsed.data.userRoleId) {
    throw new AppError("FORBIDDEN", "That coordinator is not on your campus.");
  }
  await assertCoordinatorScopeCampus({
    actorCampusId,
    userRoleId: before.user_role_id,
    batchId: parsed.data.batchId,
    sectionId: parsed.data.sectionId,
  });
  const { data, error } = await supabase
    .from("user_role_scopes")
    .update({
      programme_id: parsed.data.programmeId,
      batch_id: parsed.data.batchId,
      semester_id: parsed.data.semesterId,
      section_id: parsed.data.sectionId,
    })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new AppError("INTERNAL_ERROR");
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action: "COORDINATOR_SCOPE_CHANGED",
    entityType: "USER_ROLE_SCOPE",
    entityId: id,
    before: {
      programme_id: before.programme_id,
      batch_id: before.batch_id,
      semester_id: before.semester_id,
      section_id: before.section_id,
    },
    after: {
      programme_id: data.programme_id,
      batch_id: data.batch_id,
      semester_id: data.semester_id,
      section_id: data.section_id,
    },
  });
  return data;
}
