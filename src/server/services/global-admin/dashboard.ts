import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { OS_MODULES, isOsModule, type OsModule } from "@/lib/modules/catalog";
import { PLATFORM_AUDIT_ACTIONS } from "@/lib/super-admin/kpi-definitions";
import {
  auditAreaFromRecord,
  platformAuditActionLabel,
  sanitizeAuditRecord,
  summarizePlatformAudit,
} from "@/lib/super-admin/audit-display";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadSuperAdminCampusView } from "@/server/services/campuses/access";

export type GlobalSuperAdminDashboardDto = {
  kpis: {
    totalUsers: number;
    activeUsers: number;
    inactiveUsers: number;
    moduleAdmins: number;
    academicsAccess: number;
    admissionsAccess: number;
    placementsAccess: number;
  };
  moduleAdminByModule: Record<OsModule, number>;
  operationalCampus: { code: string; name: string } | null;
  attention: Array<{ id: string; title: string; detail: string; href: string }>;
  recentActivity: Array<{
    id: string;
    at: string;
    action: string;
    actionLabel: string;
    summary: string;
    area: string;
    actorName: string | null;
  }>;
};

function uniqueCount(ids: Iterable<string>) {
  return new Set(ids).size;
}

export async function getGlobalSuperAdminDashboard(): Promise<GlobalSuperAdminDashboardDto> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  const [
    { data: users, error: usersError },
    { data: accessRows, error: accessError },
    { data: adminRows, error: adminError },
    { data: auditRows, error: auditError },
  ] = await Promise.all([
    supabase
      .from("users")
      .select("id, status, full_name, email")
      .eq("institution_id", institutionId),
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
    supabase
      .from("audit_logs")
      .select(
        "id, created_at, action, entity_type, entity_id, metadata, before_json, after_json, actor_user_id",
      )
      .eq("institution_id", institutionId)
      .in("action", [...PLATFORM_AUDIT_ACTIONS])
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  if (usersError || accessError || adminError) {
    logger.error("Failed to load GSA dashboard aggregates", {
      users: usersError?.code,
      access: accessError?.code,
      admins: adminError?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const campusView = await loadSuperAdminCampusView();
  const selectedCampus = campusView?.selected ?? null;
  let campusUserIds: Set<string> | null = null;
  if (selectedCampus) {
    const [{ data: campusGrants }, { data: campusStudents }] = await Promise.all([
      supabase
        .from("user_campus_access")
        .select("user_id")
        .eq("institution_id", institutionId)
        .eq("campus_id", selectedCampus.id)
        .eq("status", "ACTIVE"),
      supabase
        .from("student_profiles")
        .select("user_id")
        .eq("institution_id", institutionId)
        .eq("current_campus_id", selectedCampus.id),
    ]);
    campusUserIds = new Set<string>();
    for (const row of campusGrants ?? []) {
      if (row.user_id) campusUserIds.add(row.user_id);
    }
    for (const row of campusStudents ?? []) {
      if (row.user_id) campusUserIds.add(row.user_id);
    }
  }

  const campusIds = campusUserIds;
  const scopedUsers = campusIds
    ? (users ?? []).filter((row) => campusIds.has(row.id))
    : (users ?? []);
  const scopedAccess = campusIds
    ? (accessRows ?? []).filter((row) => campusIds.has(row.user_id))
    : (accessRows ?? []);
  const scopedAdmins = campusIds
    ? (adminRows ?? []).filter((row) => campusIds.has(row.user_id))
    : (adminRows ?? []);

  const userById = new Map(scopedUsers.map((row) => [row.id, row]));
  const totalUsers = scopedUsers.length;
  const activeUsers = scopedUsers.filter((row) => row.status === "ACTIVE").length;
  const inactiveUsers = scopedUsers.filter(
    (row) => row.status === "INACTIVE" || row.status === "SUSPENDED",
  ).length;

  const accessByModule: Record<OsModule, Set<string>> = {
    ACADEMICS: new Set(),
    ADMISSIONS: new Set(),
    PLACEMENTS: new Set(),
  };
  for (const row of scopedAccess) {
    if (!isOsModule(row.module)) continue;
    accessByModule[row.module].add(row.user_id);
  }

  const adminByModule: Record<OsModule, Set<string>> = {
    ACADEMICS: new Set(),
    ADMISSIONS: new Set(),
    PLACEMENTS: new Set(),
  };
  const allAdminUsers = new Set<string>();
  for (const row of scopedAdmins) {
    const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (!moduleRow || moduleRow.status !== "ACTIVE" || !role) continue;
    if (role.code !== "MODULE_ADMIN" || !isOsModule(moduleRow.code)) continue;
    adminByModule[moduleRow.code].add(row.user_id);
    allAdminUsers.add(row.user_id);
  }

  const inactiveWithGrants = scopedUsers.filter((user) => {
    if (user.status === "ACTIVE") return false;
    return OS_MODULES.some((osModule) => accessByModule[osModule].has(user.id));
  });

  const attention: GlobalSuperAdminDashboardDto["attention"] = [];
  for (const osModule of OS_MODULES) {
    if (adminByModule[osModule].size === 0) {
      attention.push({
        id: `no-admin-${osModule}`,
        title: `No active ${osModule.charAt(0)}${osModule.slice(1).toLowerCase()} Module Admin`,
        detail: `Assign a Module Admin so ${osModule.toLowerCase()} governance remains covered.`,
        href: "/super-admin/admins",
      });
    }
  }
  if (inactiveWithGrants.length > 0) {
    attention.push({
      id: "inactive-with-grants",
      title: `${inactiveWithGrants.length} inactive user(s) still hold module grants`,
      detail: "Review Module Access for inactive accounts that retain ACTIVE grants.",
      href: "/super-admin/module-access",
    });
  }

  const nameLookupIds = [
    ...new Set(
      (auditRows ?? []).flatMap((row) =>
        [row.entity_id, row.actor_user_id].filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        ),
      ),
    ),
  ];
  const nameById = new Map<string, string>();
  for (const [id, user] of userById) nameById.set(id, user.full_name);
  const missingIds = nameLookupIds.filter((id) => !nameById.has(id));
  if (missingIds.length > 0) {
    const { data: extras } = await supabase
      .from("users")
      .select("id, full_name")
      .in("id", missingIds);
    for (const row of extras ?? []) nameById.set(row.id, row.full_name);
  }

  const recentActivity = (auditError ? [] : auditRows ?? []).map((row) => {
    const metadata = sanitizeAuditRecord(
      (row.metadata ?? {}) as Record<string, unknown>,
    );
    const before = sanitizeAuditRecord(
      (row.before_json ?? null) as Record<string, unknown> | null,
    );
    const after = sanitizeAuditRecord(
      (row.after_json ?? null) as Record<string, unknown> | null,
    );
    const targetName = row.entity_id ? nameById.get(row.entity_id) ?? null : null;
    return {
      id: row.id,
      at: row.created_at,
      action: row.action,
      actionLabel: platformAuditActionLabel(row.action),
      summary: summarizePlatformAudit({
        action: row.action,
        entityType: row.entity_type,
        metadata,
        before,
        after,
        targetName,
      }),
      area: auditAreaFromRecord({
        action: row.action,
        entityType: row.entity_type,
        metadata,
      }),
      actorName: row.actor_user_id ? nameById.get(row.actor_user_id) ?? null : null,
    };
  });

  return {
    operationalCampus: selectedCampus
      ? { code: selectedCampus.code, name: selectedCampus.name }
      : null,
    kpis: {
      totalUsers,
      activeUsers,
      inactiveUsers,
      moduleAdmins: uniqueCount(allAdminUsers),
      academicsAccess: accessByModule.ACADEMICS.size,
      admissionsAccess: accessByModule.ADMISSIONS.size,
      placementsAccess: accessByModule.PLACEMENTS.size,
    },
    moduleAdminByModule: {
      ACADEMICS: adminByModule.ACADEMICS.size,
      ADMISSIONS: adminByModule.ADMISSIONS.size,
      PLACEMENTS: adminByModule.PLACEMENTS.size,
    },
    attention,
    recentActivity,
  };
}
