import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { type OsModule, isOsModule } from "@/lib/modules/catalog";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";
import { assertHasRole } from "@/server/authz/policies";
import type { RoleCode } from "@/types/roles";

export async function listAuthorizedModules(userId: string): Promise<OsModule[]> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("user_module_access")
    .select("module")
    .eq("user_id", userId)
    .eq("status", "ACTIVE");

  if (error) {
    logger.error("Failed to load module access", { userId, code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  return (data ?? [])
    .map((row) => row.module)
    .filter(isOsModule);
}

export async function userHasModule(userId: string, moduleCode: OsModule) {
  const modules = await listAuthorizedModules(userId);
  return modules.includes(moduleCode);
}

export async function requireModule(moduleCode: OsModule): Promise<SessionUser> {
  const session = await requireActiveUser();
  const allowed = await userHasModule(session.user.id, moduleCode);
  if (!allowed) {
    throw new AppError("FORBIDDEN", "You do not have access to this ISSM module.");
  }
  return session;
}

export async function requireModuleRole(
  moduleCode: OsModule,
  required: RoleCode[],
): Promise<SessionUser> {
  const session = await requireModule(moduleCode);
  assertHasRole(session.roles, required);
  return session;
}

export async function requireAcademicRole(required: RoleCode[]): Promise<SessionUser> {
  const session = await requireModule("ACADEMICS");
  assertHasRole(session.roles, required);
  return session;
}

export async function grantModuleAccess(input: {
  institutionId: string;
  userId: string;
  module: OsModule;
  grantedBy: string | null;
}) {
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.from("user_module_access").upsert(
    {
      institution_id: input.institutionId,
      user_id: input.userId,
      module: input.module,
      status: "ACTIVE",
      granted_by: input.grantedBy,
    },
    { onConflict: "user_id,module" },
  );
  if (error) {
    logger.error("Module access grant failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
}
