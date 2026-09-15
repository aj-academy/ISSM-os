import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type { RoleCode } from "@/types/roles";

export { userStatusForFaculty, userStatusForStudent } from "@/lib/people/account-status";

export async function provisionAuthUser(input: {
  email: string;
  fullName: string;
  institutionId: string;
  role: RoleCode;
  actorUserId: string;
}) {
  if (!isServiceRoleConfigured()) {
    throw new AppError(
      "INTERNAL_ERROR",
      "User provisioning requires a configured development Supabase project.",
    );
  }

  const supabase = createServiceRoleClient();
  const { data, error } = await supabase.auth.admin.inviteUserByEmail(input.email, {
    data: { full_name: input.fullName },
  });

  if (error || !data.user) {
    logger.error("Auth invite failed", { code: error?.code ?? "invite" });
    if (error?.message?.toLowerCase().includes("already")) {
      const existing = await findUserByEmail(input.institutionId, input.email);
      if (existing) {
        await assignRole(existing.id, input.role, input.actorUserId);
        await grantAcademicsModule(existing.id, input.institutionId, input.actorUserId);
        return existing;
      }
      throw new AppError("CONFLICT", "An account already exists for this email.");
    }
    throw new AppError("INTERNAL_ERROR", "The account could not be provisioned.");
  }

  const userId = data.user.id;
  await waitForAppUser(userId);
  await assignRole(userId, input.role, input.actorUserId);
  await grantAcademicsModule(userId, input.institutionId, input.actorUserId);
  return { id: userId, email: input.email };
}

async function waitForAppUser(userId: string) {
  const supabase = createServiceRoleClient();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data } = await supabase.from("users").select("id").eq("id", userId).maybeSingle();
    if (data) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new AppError("INTERNAL_ERROR", "The application user record was not created.");
}

async function findUserByEmail(institutionId: string, email: string) {
  const supabase = createServiceRoleClient();
  const { data } = await supabase
    .from("users")
    .select("id, email")
    .eq("institution_id", institutionId)
    .ilike("email", email)
    .maybeSingle();
  return data;
}

export async function assignRole(userId: string, role: RoleCode, actorUserId: string) {
  const supabase = createServiceRoleClient();
  const { data: roleRow, error: roleError } = await supabase
    .from("roles")
    .select("id")
    .eq("code", role)
    .maybeSingle();
  if (roleError || !roleRow) {
    throw new AppError("INTERNAL_ERROR", "Required role is missing.");
  }

  const { error } = await supabase.from("user_roles").upsert(
    {
      user_id: userId,
      role_id: roleRow.id,
      status: "ACTIVE",
      assigned_by: actorUserId,
    },
    { onConflict: "user_id,role_id" },
  );
  if (error) {
    logger.error("Role assignment failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}

async function grantAcademicsModule(userId: string, institutionId: string, actorUserId: string) {
  const supabase = createServiceRoleClient();
  const { error } = await supabase.from("user_module_access").upsert(
    {
      institution_id: institutionId,
      user_id: userId,
      module: "ACADEMICS",
      status: "ACTIVE",
      granted_by: actorUserId,
    },
    { onConflict: "user_id,module" },
  );
  if (error) {
    logger.error("Academic module grant failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}

export async function syncAppUserStatus(input: {
  userId: string;
  institutionId: string;
  status: "ACTIVE" | "INACTIVE";
  fullName?: string;
}) {
  const supabase = createServiceRoleClient();
  const { error } = await supabase
    .from("users")
    .update({
      status: input.status,
      disabled_at: input.status === "ACTIVE" ? null : new Date().toISOString(),
      ...(input.fullName ? { full_name: input.fullName } : {}),
    })
    .eq("id", input.userId)
    .eq("institution_id", input.institutionId);
  if (error) {
    logger.error("User status sync failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}
