import "server-only";

import { assertScopeHierarchy } from "@/lib/academic/hierarchy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { coordinatorScopeInputSchema, zodFieldErrors } from "@/lib/validation/academic-mapping";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadPlacementRefs } from "@/server/services/academic-mapping/refs";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

export async function listCoordinatorScopes() {
  requireConfigured();
  const session = await requireAcademicAdmin();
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
  const ids = scoped.map((row) => row.id);
  const { data: scopes } = ids.length
    ? await supabase
        .from("user_role_scopes")
        .select("id, user_role_id, programme_id, batch_id, semester_id, section_id")
        .in("user_role_id", ids)
    : { data: [] };
  return { coordinators: scoped, scopes: scopes ?? [] };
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

  const refs = await loadPlacementRefs(parsed.data);
  assertScopeHierarchy(session.user.institution_id, refs);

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
  const refs = await loadPlacementRefs(parsed.data);
  assertScopeHierarchy(session.user.institution_id, refs);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase.from("user_role_scopes").select("*").eq("id", id).maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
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
