import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { OS_MODULES, isOsModule, type OsModule } from "@/lib/modules/catalog";
import {
  buildStaticRoleCatalogue,
  matrixRoleLabel,
  moduleCatalogueCopy,
  permissionAreaFromKey,
  permissionBusinessLabel,
  PLATFORM_MATRIX_ROLE_CODES,
  type GovernanceRoleDefinition,
} from "@/lib/super-admin/governance-catalog";
import { isAdmissionsStaffRole } from "@/types/admissions";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type GovernanceRoleRow = GovernanceRoleDefinition & {
  assignedUsers: number | null;
  statusLabel: string;
};

export type PermissionMatrixPermission = {
  key: string;
  label: string;
  description: string;
  area: "Platform" | "Academics" | "Admissions" | "Placements";
  scope: string;
  moduleCode: string | null;
  grantedRoleCodes: string[];
};

export type PermissionMatrixDto = {
  roleColumns: Array<{ code: string; label: string }>;
  permissions: PermissionMatrixPermission[];
};

export type ModuleCatalogueRow = {
  code: OsModule;
  name: string;
  description: string;
  status: string;
  accessCount: number;
  adminCount: number;
};

export async function listGovernanceRoles(): Promise<GovernanceRoleRow[]> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const catalogue = buildStaticRoleCatalogue();

  const [
    { data: platformRoles, error: platformError },
    { data: moduleRoles, error: moduleError },
    { data: admissionsRows, error: admissionsError },
  ] = await Promise.all([
    supabase
      .from("user_roles")
      .select("user_id, status, users!user_roles_user_id_fkey!inner(institution_id), roles!inner(code)")
      .eq("status", "ACTIVE")
      .eq("users.institution_id", institutionId),
    supabase
      .from("user_module_roles")
      .select("user_id, status, roles!inner(code)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE"),
    supabase
      .from("admissions_staff_memberships")
      .select("user_id, role_code, status")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE"),
  ]);

  if (platformError || moduleError || admissionsError) {
    logger.error("Failed to load governance role assignment counts", {
      platform: platformError?.code,
      module: moduleError?.code,
      admissions: admissionsError?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const counts = new Map<string, Set<string>>();
  const bump = (code: string, userId: string) => {
    const set = counts.get(code) ?? new Set<string>();
    set.add(userId);
    counts.set(code, set);
  };

  for (const row of platformRoles ?? []) {
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (role?.code) bump(role.code, row.user_id);
  }
  for (const row of moduleRoles ?? []) {
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (role?.code) bump(role.code, row.user_id);
  }
  for (const row of admissionsRows ?? []) {
    if (row.role_code) bump(row.role_code, row.user_id);
  }

  return catalogue.map((role) => ({
    ...role,
    assignedUsers: counts.get(role.code)?.size ?? 0,
    statusLabel: role.deprecated ? "Deprecated" : "Active catalogue",
  }));
}

export async function getPermissionMatrix(): Promise<PermissionMatrixDto> {
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();

  const [{ data: permissions, error: permError }, { data: links, error: linkError }, { data: roles, error: roleError }] =
    await Promise.all([
      supabase
        .from("permissions")
        .select("id, key, description, scope, modules(code)")
        .order("key", { ascending: true }),
      supabase.from("role_permissions").select("role_id, permission_id"),
      supabase.from("roles").select("id, code"),
    ]);

  if (permError || linkError || roleError) {
    logger.error("Failed to load permission matrix", {
      perm: permError?.code,
      link: linkError?.code,
      role: roleError?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const roleIdToCode = new Map((roles ?? []).map((row) => [row.id, row.code]));
  const grantedByPermission = new Map<string, Set<string>>();
  for (const link of links ?? []) {
    const roleCode = roleIdToCode.get(link.role_id);
    if (!roleCode) continue;
    const set = grantedByPermission.get(link.permission_id) ?? new Set<string>();
    set.add(roleCode);
    grantedByPermission.set(link.permission_id, set);
  }

  const matrixPermissions: PermissionMatrixPermission[] = (permissions ?? []).map((row) => {
    const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const moduleCode =
      moduleRow && typeof moduleRow === "object" && "code" in moduleRow
        ? String(moduleRow.code)
        : null;
    return {
      key: row.key,
      label: permissionBusinessLabel(row.key),
      description: row.description || permissionBusinessLabel(row.key),
      area: permissionAreaFromKey(row.key),
      scope: row.scope,
      moduleCode,
      grantedRoleCodes: [...(grantedByPermission.get(row.id) ?? new Set())].sort(),
    };
  });

  return {
    roleColumns: PLATFORM_MATRIX_ROLE_CODES.map((code) => ({
      code,
      label: matrixRoleLabel(code),
    })),
    permissions: matrixPermissions,
  };
}

export async function listModuleCatalogue(): Promise<ModuleCatalogueRow[]> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  const [
    { data: accessRows, error: accessError },
    { data: adminRows, error: adminError },
    { data: modules, error: modulesError },
  ] = await Promise.all([
    supabase
      .from("user_module_access")
      .select("user_id, module, status")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE"),
    supabase
      .from("user_module_roles")
      .select("user_id, status, modules!inner(code, status), roles!inner(code)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE"),
    supabase.from("modules").select("code, status").in("code", [...OS_MODULES]),
  ]);

  if (accessError || adminError || modulesError) {
    logger.error("Failed to load module catalogue", {
      access: accessError?.code,
      admin: adminError?.code,
      modules: modulesError?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const statusByCode = new Map((modules ?? []).map((row) => [row.code, row.status]));
  const accessByModule: Record<OsModule, Set<string>> = {
    ACADEMICS: new Set(),
    ADMISSIONS: new Set(),
    PLACEMENTS: new Set(),
  };
  for (const row of accessRows ?? []) {
    if (!isOsModule(row.module)) continue;
    accessByModule[row.module].add(row.user_id);
  }

  const adminByModule: Record<OsModule, Set<string>> = {
    ACADEMICS: new Set(),
    ADMISSIONS: new Set(),
    PLACEMENTS: new Set(),
  };
  for (const row of adminRows ?? []) {
    const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (!moduleRow || moduleRow.status !== "ACTIVE" || !role) continue;
    if (role.code !== "MODULE_ADMIN" || !isOsModule(moduleRow.code)) continue;
    adminByModule[moduleRow.code].add(row.user_id);
  }

  return OS_MODULES.map((code) => {
    const copy = moduleCatalogueCopy(code);
    const status = statusByCode.get(code) ?? "ACTIVE";
    return {
      ...copy,
      status: status === "ACTIVE" ? "Active" : status,
      accessCount: accessByModule[code].size,
      adminCount: adminByModule[code].size,
    };
  });
}

export function isCatalogueAdmissionsRole(code: string) {
  return isAdmissionsStaffRole(code);
}
