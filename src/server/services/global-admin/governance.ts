import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { OS_MODULES, isOsModule, type OsModule } from "@/lib/modules/catalog";
import {
  AUTH_SOURCE_LABELS,
  EFFECTIVE_CAPABILITIES,
  MATRIX_ROLE_COLUMNS,
  PERMISSION_SCOPE_LABELS,
  scopeForRole,
  type AuthSourceKind,
  type PermissionScopeValue,
} from "@/lib/super-admin/effective-permissions";
import {
  buildStaticRoleCatalogue,
  buildStoredOnlyAdmissionsRole,
  MODULE_SUPPORTED_ROLES,
  moduleCatalogueCopy,
  type GovernanceRoleDefinition,
} from "@/lib/super-admin/governance-catalog";
import { isAdmissionsStaffRole } from "@/types/admissions";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type GovernanceRoleRow = GovernanceRoleDefinition & {
  assignedUsers: number;
  statusLabel: string;
  campusDistribution: Array<{ campusId: string; campusName: string; count: number }>;
};

export type PermissionMatrixCell = {
  roleCode: string;
  scope: PermissionScopeValue;
  label: string;
};

export type PermissionMatrixPermission = {
  key: string;
  label: string;
  description: string;
  area: "Platform" | "Academics" | "Admissions" | "Placements";
  authSource: AuthSourceKind;
  authSourceLabel: string;
  cells: PermissionMatrixCell[];
  /** @deprecated Prefer cells; retained for older UI paths. */
  scope: string;
  moduleCode: string | null;
  grantedRoleCodes: string[];
};

export type PermissionMatrixDto = {
  mode: "READ_ONLY";
  roleColumns: Array<{ code: string; label: string }>;
  permissions: PermissionMatrixPermission[];
  notice: string;
};

export type ModuleCatalogueRow = {
  code: OsModule;
  name: string;
  description: string;
  status: string;
  accessCount: number;
  adminCount: number;
  supportedRoles: string[];
  scopeBehavior: string;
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
    { data: campuses, error: campusError },
    { data: campusGrants, error: grantError },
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
    supabase
      .from("campuses")
      .select("id, name, status")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name"),
    supabase
      .from("user_campus_access")
      .select("user_id, campus_id, status")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE"),
  ]);

  if (platformError || moduleError || admissionsError || campusError || grantError) {
    logger.error("Failed to load governance role assignment counts", {
      platform: platformError?.code,
      module: moduleError?.code,
      admissions: admissionsError?.code,
      campus: campusError?.code,
      grant: grantError?.code,
    });
    throw new AppError("INTERNAL_ERROR", "Roles could not be loaded.");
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

  const campusNameById = new Map((campuses ?? []).map((row) => [row.id, row.name]));
  const campusesByUser = new Map<string, Set<string>>();
  for (const grant of campusGrants ?? []) {
    const set = campusesByUser.get(grant.user_id) ?? new Set<string>();
    set.add(grant.campus_id);
    campusesByUser.set(grant.user_id, set);
  }

  function distributionFor(userIds: Set<string>) {
    const byCampus = new Map<string, number>();
    for (const userId of userIds) {
      const campusIds = campusesByUser.get(userId);
      if (!campusIds || campusIds.size === 0) continue;
      for (const campusId of campusIds) {
        byCampus.set(campusId, (byCampus.get(campusId) ?? 0) + 1);
      }
    }
    return [...byCampus.entries()]
      .map(([campusId, count]) => ({
        campusId,
        campusName: campusNameById.get(campusId) ?? campusId,
        count,
      }))
      .sort((a, b) => a.campusName.localeCompare(b.campusName));
  }

  const knownCodes = new Set(catalogue.map((role) => role.code));
  const extras: GovernanceRoleDefinition[] = [];
  for (const code of counts.keys()) {
    if (knownCodes.has(code)) continue;
    if (isAdmissionsStaffRole(code)) continue;
    // Preserve stored admissions codes such as FINANCE_OFFICER.
    extras.push(buildStoredOnlyAdmissionsRole(code));
    knownCodes.add(code);
  }

  return [...catalogue, ...extras].map((role) => {
    const holders = counts.get(role.code) ?? new Set<string>();
    return {
      ...role,
      assignedUsers: holders.size,
      statusLabel: role.deprecated
        ? "Deprecated"
        : role.storedOnly
          ? "Stored role"
          : "Active catalogue",
      campusDistribution: distributionFor(holders),
    };
  });
}

export async function getPermissionMatrix(): Promise<PermissionMatrixDto> {
  await requireGlobalSuperAdmin();

  const permissions: PermissionMatrixPermission[] = EFFECTIVE_CAPABILITIES.map((capability) => {
    const cells = MATRIX_ROLE_COLUMNS.map((role) => {
      const scope = scopeForRole(capability, role.code);
      return {
        roleCode: role.code,
        scope,
        label: PERMISSION_SCOPE_LABELS[scope],
      };
    });
    return {
      key: capability.key,
      label: capability.label,
      description: capability.description,
      area: capability.area,
      authSource: capability.authSource,
      authSourceLabel: AUTH_SOURCE_LABELS[capability.authSource],
      cells,
      scope: capability.authSource,
      moduleCode:
        capability.area === "Admissions"
          ? "ADMISSIONS"
          : capability.area === "Academics"
            ? "ACADEMICS"
            : capability.area === "Placements"
              ? "PLACEMENTS"
              : null,
      grantedRoleCodes: cells.filter((cell) => cell.scope !== "NONE").map((cell) => cell.roleCode),
    };
  });

  return {
    mode: "READ_ONLY",
    roleColumns: MATRIX_ROLE_COLUMNS.map((row) => ({ code: row.code, label: row.label })),
    permissions,
    notice:
      "Read-only effective access. Permissions are enforced by server guards, module membership, campus grants, assignment scope, and RLS — not by editable checkboxes.",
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
    throw new AppError("INTERNAL_ERROR", "Modules could not be loaded.");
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

  const scopeBehavior: Record<OsModule, string> = {
    ACADEMICS: "Module Admins are campus-bound. Faculty and coordinators use assignment scope. Students are self-only.",
    ADMISSIONS: "Staff memberships and Module Admins operate within admissions campus context.",
    PLACEMENTS: "Module Admins and Placement Coordinators follow campus-scoped placement operations.",
  };

  return OS_MODULES.map((code) => {
    const copy = moduleCatalogueCopy(code);
    const status = statusByCode.get(code) ?? "ACTIVE";
    return {
      ...copy,
      status: status === "ACTIVE" ? "Active" : status,
      accessCount: accessByModule[code].size,
      adminCount: adminByModule[code].size,
      supportedRoles: [...MODULE_SUPPORTED_ROLES[code]],
      scopeBehavior: scopeBehavior[code],
    };
  });
}

export function isCatalogueAdmissionsRole(code: string) {
  return isAdmissionsStaffRole(code);
}
