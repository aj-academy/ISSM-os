import "server-only";

import { writeAuditLog } from "@/server/audit/write-audit";
import { isServiceRoleConfigured } from "@/lib/env/server";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  derivePlatformUserInvitationStatus,
  PLATFORM_INVITATION_AUDIT_ACTIONS,
  type PlatformInvitationStatus,
  type StaffInviteAuditSnapshot,
} from "@/lib/academic/staff-invitation-status";
import { formatAssignedCampusNames } from "@/lib/academic/staff-campus-display";
import { OS_MODULES, isOsModule, type OsModule } from "@/lib/modules/catalog";
import { resolveUserCampusEditPolicy } from "@/lib/super-admin/campus-membership-policy";
import { isCampusMembershipCurrentlyEffective } from "@/server/services/campuses/session-campus-prefetch";
import { summarizePlatformAudit } from "@/lib/super-admin/audit-display";
import type { IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";
import { buildIssmServerPageMeta } from "@/lib/datatable/server-page";
import {
  mergeOperationalUserIds,
  operationalPageBounds,
  operationalPersonIncluded,
  pageOperationalRows,
} from "@/lib/super-admin/operational-campus";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  compareUsersDirectoryRows,
  compareUsersDirectoryStorageOrder,
  parseUsersDirectoryQuery,
  usersDirectoryOrderColumns,
  USERS_DIRECTORY_MAX_PAGE_SIZE,
  USERS_DIRECTORY_SEARCH_COLUMNS,
} from "@/lib/super-admin/users-directory-page";
import {
  DIRECTORY_FILTER_QUERY_CAP,
  directoryCampusIds,
  directoryClauseFilters,
  directoryClauseKey,
  directoryRelationshipSelect,
  mergeOrderedDirectoryRows,
  planDirectoryFilter,
  prepareDirectoryClauses,
  type DirectoryRelationClause,
  type SignedDirectoryQuery,
} from "@/lib/super-admin/users-directory-filter";
import {
  parseUserDirectoryCategory,
  type UserDirectoryCategory,
} from "@/lib/super-admin/user-categories";
import {
  applyInstitutionalUserScope,
  dataClassColumnMissing,
  resolveStoredDataClass,
  type DataClass,
} from "@/lib/identity/data-class";
import {
  filterAuditLogsByDataClass,
  resolveInstitutionalUserScopeOptions,
} from "@/server/identity/user-scope";
import { loadSuperAdminCampusView } from "@/server/services/campuses/access";
import { grantModuleAccess } from "@/server/authz/modules";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { syncAppUserStatus } from "@/server/services/user-provisioning/provision";
import type { RoleCode } from "@/types/roles";

export type PlatformUserDirectoryRow = {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  status: string;
  invitation_status: PlatformInvitationStatus;
  invitation_status_label: string;
  institution_id: string;
  institution_name: string | null;
  platform_roles: string[];
  module_access: OsModule[];
  module_roles: Array<{ module: OsModule; role: string }>;
  /** Raw admissions_staff_memberships.role_code values (includes FINANCE_OFFICER). */
  admissions_roles: string[];
  campus_id: string | null;
  campus_ids: string[];
  campus_name: string | null;
  data_class: DataClass;
  data_class_evidence: string | null;
  created_at: string | null;
};

export type PlatformUserPage = {
  items: PlatformUserDirectoryRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type PlatformUserDetail = PlatformUserDirectoryRow & {
  modules: Array<{
    module: OsModule;
    access: boolean;
    roles: string[];
    admissionsRoles: string[];
  }>;
  recentAccessActivity: Array<{
    id: string;
    at: string;
    action: string;
    summary: string;
  }>;
};

export type ModuleAdminRow = {
  user_id: string;
  full_name: string;
  email: string;
  status: string;
  module: OsModule;
  role: string;
  campus_id: string | null;
  campus_ids: string[];
  campus_name: string | null;
  assigned_on: string | null;
};

export type UserDirectoryCategoryCount = Record<UserDirectoryCategory, number>;

function asRoleCodes(rows: Array<{ status: string; roles: { code: string } | { code: string }[] | null }> | null) {
  if (!rows) return [] as string[];
  const codes: string[] = [];
  for (const row of rows) {
    if (row.status !== "ACTIVE") continue;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (role?.code && !codes.includes(role.code)) codes.push(role.code);
  }
  return codes;
}

async function assertSameInstitution(actorInstitutionId: string, targetUserId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("users")
    .select("id, institution_id, status, email, full_name")
    .eq("id", targetUserId)
    .maybeSingle();
  if (error) {
    logger.error("Failed to load target user for GSA action", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", "User not found.");
  if (data.institution_id !== actorInstitutionId) {
    throw new AppError("FORBIDDEN", "You can only manage users in your institution.");
  }
  return data;
}

async function countActiveGlobalSuperAdmins(institutionId: string): Promise<number> {
  const supabase = await createAuthenticatedServerClient();
  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE");
  if (usersError) {
    logger.error("Failed to list active users for GSA count", { code: usersError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const ids = (users ?? []).map((row) => row.id);
  if (ids.length === 0) return 0;
  const { data, error } = await supabase
    .from("user_roles")
    .select("user_id, status, roles!inner(code)")
    .eq("status", "ACTIVE")
    .in("user_id", ids);
  if (error) {
    logger.error("Failed to count global super admins", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  let count = 0;
  for (const row of data ?? []) {
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (role?.code === "GLOBAL_SUPER_ADMIN" || role?.code === "SUPER_ADMIN") count += 1;
  }
  return count;
}

async function userIsActiveGlobalSuperAdmin(userId: string): Promise<boolean> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("user_roles")
    .select("status, roles!inner(code)")
    .eq("user_id", userId)
    .eq("status", "ACTIVE");
  if (error) {
    logger.error("Failed to inspect GSA roles", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return asRoleCodes(data).some((code) => code === "GLOBAL_SUPER_ADMIN" || code === "SUPER_ADMIN");
}

export async function listPlatformUsers(limit = 200): Promise<PlatformUserDirectoryRow[]> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const userScopeOptions = await resolveUserScopeOptions(supabase, institutionId, session.user.id);

  const { data: users, error: usersError } = await applyInstitutionalUserScope(
    supabase
      .from("users")
      .select("id, email, full_name, phone, status, institution_id, created_at")
      .eq("institution_id", institutionId),
    userScopeOptions,
  )
    .order("full_name", { ascending: true })
    .limit(limit);

  if (usersError) {
    logger.error("Failed to list platform users", { code: usersError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  return enrichDirectoryUsers(institutionId, users ?? []);
}

type AuthInvitationProbe = {
  authLookupOk: boolean;
  invitedAt: string | null;
  emailConfirmedAt: string | null;
  lastSignInAt: string | null;
};

const AUTH_LIST_BATCH_SIZE = 200;
const AUTH_LIST_MAX_PAGES = 5;
const AUTH_FALLBACK_CONCURRENCY = 5;

async function loadLatestPlatformInviteAudits(
  institutionId: string,
  userIds: readonly string[],
): Promise<Map<string, StaffInviteAuditSnapshot>> {
  const map = new Map<string, StaffInviteAuditSnapshot>();
  if (userIds.length === 0 || !isServiceRoleConfigured()) return map;
  try {
    const service = createServiceRoleClient();
    const { data, error } = await service
      .from("audit_logs")
      .select("entity_id, action, after_json, created_at")
      .eq("institution_id", institutionId)
      .in("entity_id", [...userIds])
      .in("action", [...PLATFORM_INVITATION_AUDIT_ACTIONS])
      .order("created_at", { ascending: false })
      .limit(Math.max(50, userIds.length * 4));
    if (error) return map;
    for (const row of data ?? []) {
      const entityId = row.entity_id as string | null;
      if (!entityId || map.has(entityId)) continue;
      const after = (
        row.after_json && typeof row.after_json === "object" ? row.after_json : {}
      ) as Record<string, unknown>;
      map.set(entityId, {
        action: String(row.action ?? ""),
        delivery: typeof after.delivery === "string" ? after.delivery : null,
        failed: after.failed === true,
        createdAt: String(row.created_at ?? ""),
      });
    }
  } catch {
    // Non-fatal: degrade cleanly when audit lookup fails.
  }
  return map;
}

/**
 * Batched server-side Auth metadata retrieval for the current Users page.
 * Scans paged `auth.admin.listUsers` batches first (1 request for <=200 Auth users)
 * with early exit once all page IDs are resolved, falling back to bounded-concurrency
 * `getUserById` only for any IDs beyond the initial scan window.
 */
async function loadBatchedAuthInvitationProbes(
  userIds: readonly string[],
): Promise<Map<string, AuthInvitationProbe>> {
  const probes = new Map<string, AuthInvitationProbe>();
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0 || !isServiceRoleConfigured()) return probes;

  const remaining = new Set(uniqueIds);
  try {
    const service = createServiceRoleClient();
    for (let page = 1; page <= AUTH_LIST_MAX_PAGES && remaining.size > 0; page += 1) {
      const { data, error } = await service.auth.admin.listUsers({
        page,
        perPage: AUTH_LIST_BATCH_SIZE,
      });
      if (error) {
        logger.warn("Batched Auth user metadata scan failed for GSA directory", {
          code: error.code ?? "listUsers",
        });
        break;
      }
      const batch = data?.users ?? [];
      for (const authUser of batch) {
        if (!authUser?.id || !remaining.has(authUser.id)) continue;
        probes.set(authUser.id, {
          authLookupOk: true,
          invitedAt: authUser.invited_at ?? null,
          emailConfirmedAt: authUser.email_confirmed_at ?? authUser.confirmed_at ?? null,
          lastSignInAt: authUser.last_sign_in_at ?? null,
        });
        remaining.delete(authUser.id);
      }
      if (batch.length < AUTH_LIST_BATCH_SIZE) {
        // Exhausted all Auth users — any remaining IDs do not exist in Auth.
        break;
      }
    }

    if (remaining.size > 0) {
      const unresolved = [...remaining];
      for (let i = 0; i < unresolved.length; i += AUTH_FALLBACK_CONCURRENCY) {
        const slice = unresolved.slice(i, i + AUTH_FALLBACK_CONCURRENCY);
        const results = await Promise.all(
          slice.map(async (id): Promise<readonly [string, AuthInvitationProbe]> => {
            try {
              const { data, error } = await service.auth.admin.getUserById(id);
              if (error || !data?.user) {
                return [
                  id,
                  {
                    authLookupOk: false,
                    invitedAt: null,
                    emailConfirmedAt: null,
                    lastSignInAt: null,
                  },
                ];
              }
              return [
                id,
                {
                  authLookupOk: true,
                  invitedAt: data.user.invited_at ?? null,
                  emailConfirmedAt:
                    data.user.email_confirmed_at ?? data.user.confirmed_at ?? null,
                  lastSignInAt: data.user.last_sign_in_at ?? null,
                },
              ];
            } catch {
              return [
                id,
                {
                  authLookupOk: false,
                  invitedAt: null,
                  emailConfirmedAt: null,
                  lastSignInAt: null,
                },
              ];
            }
          }),
        );
        for (const [id, probe] of results) {
          probes.set(id, probe);
        }
      }
    }
  } catch {
    // Non-fatal: rows without probes degrade to Invitation status unavailable.
  }

  return probes;
}

async function enrichDirectoryUsers(
  institutionId: string,
  users: Array<{
    id: string;
    email: string;
    full_name: string;
    phone?: string | null;
    status: string;
    institution_id: string;
    created_at?: string | null;
  }>,
): Promise<PlatformUserDirectoryRow[]> {
  const supabase = await createAuthenticatedServerClient();
  const userIds = users.map((row) => row.id);
  if (userIds.length === 0) return [];

  const [
    { data: accessRows },
    { data: moduleRoleRows },
    { data: roleRows },
    { data: admissionsRows },
    { data: institution },
    { data: dataClassRows, error: dataClassError },
    inviteAudits,
    authProbes,
  ] = await Promise.all([
    supabase
      .from("user_module_access")
      .select("user_id, module, status")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("user_id", userIds),
    supabase
      .from("user_module_roles")
      .select("user_id, status, modules!inner(code, status), roles!inner(code)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("user_id", userIds),
    supabase
      .from("user_roles")
      .select("user_id, status, roles!inner(code)")
      .eq("status", "ACTIVE")
      .in("user_id", userIds),
    supabase
      .from("admissions_staff_memberships")
      .select("user_id, role_code, status")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("user_id", userIds),
    supabase.from("institutions").select("id, name").eq("id", institutionId).maybeSingle(),
    supabase
      .from("users")
      .select("id, data_class, data_class_evidence")
      .eq("institution_id", institutionId)
      .in("id", userIds),
    loadLatestPlatformInviteAudits(institutionId, userIds),
    loadBatchedAuthInvitationProbes(userIds),
  ]);

  const dataClassByUser = new Map<string, { dataClass: DataClass; evidence: string | null }>();
  if (!dataClassError) {
    for (const row of dataClassRows ?? []) {
      const uid = typeof row.id === "string" ? row.id : "";
      if (!uid) continue;
      dataClassByUser.set(uid, {
        dataClass: resolveStoredDataClass((row as { data_class?: string | null }).data_class),
        evidence:
          typeof (row as { data_class_evidence?: unknown }).data_class_evidence === "string"
            ? ((row as { data_class_evidence?: string }).data_class_evidence ?? null)
            : null,
      });
    }
  } else if (!dataClassColumnMissing(dataClassError)) {
    logger.warn("Users directory data_class enrichment lookup failed", { code: dataClassError.code });
  }

  const accessByUser = new Map<string, OsModule[]>();
  for (const row of accessRows ?? []) {
    if (!isOsModule(row.module)) continue;
    const list = accessByUser.get(row.user_id) ?? [];
    if (!list.includes(row.module)) list.push(row.module);
    accessByUser.set(row.user_id, list);
  }

  const moduleRolesByUser = new Map<string, Array<{ module: OsModule; role: string }>>();
  for (const row of moduleRoleRows ?? []) {
    const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (!moduleRow || moduleRow.status !== "ACTIVE" || !role || !isOsModule(moduleRow.code)) continue;
    const list = moduleRolesByUser.get(row.user_id) ?? [];
    list.push({ module: moduleRow.code, role: role.code });
    moduleRolesByUser.set(row.user_id, list);
  }

  const platformByUser = new Map<string, string[]>();
  for (const row of roleRows ?? []) {
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (!role?.code) continue;
    const list = platformByUser.get(row.user_id) ?? [];
    if (!list.includes(role.code)) list.push(role.code);
    platformByUser.set(row.user_id, list);
  }

  const admissionsByUser = new Map<string, string[]>();
  for (const row of admissionsRows ?? []) {
    const list = admissionsByUser.get(row.user_id) ?? [];
    const code = typeof row.role_code === "string" ? row.role_code : "";
    if (!code) continue;
    // Preserve exact stored codes (including FINANCE_OFFICER not in ADMISSIONS_STAFF_ROLES).
    if (!list.includes(code)) list.push(code);
    admissionsByUser.set(row.user_id, list);
  }

  const campusesByUser = new Map<
    string,
    Array<{ id: string; code: string; name: string; displayOrder: number }>
  >();
  const { data: campusRows, error: campusError } = await supabase
    .from("user_campus_access")
    .select("user_id, campus_id, effective_from, effective_to, campuses!inner(id, code, name, display_order)")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("user_id", userIds);
  if (!campusError) {
    const nowMs = Date.now();
    for (const row of campusRows ?? []) {
      if (
        !isCampusMembershipCurrentlyEffective(
          row as { effective_from?: string | null; effective_to?: string | null },
          nowMs,
        )
      ) {
        continue;
      }
      const campus = Array.isArray(row.campuses) ? row.campuses[0] : row.campuses;
      if (!campus?.id) continue;
      const list = campusesByUser.get(row.user_id) ?? [];
      if (!list.some((existing) => existing.id === (campus.id as string))) {
        list.push({
          id: campus.id as string,
          code: String((campus as { code?: string }).code ?? ""),
          name: String((campus as { name?: string }).name ?? ""),
          displayOrder: Number((campus as { display_order?: number | null }).display_order ?? 0),
        });
      }
      campusesByUser.set(row.user_id, list);
    }
  }

  const unresolved = userIds.filter((id) => !campusesByUser.has(id));
  if (unresolved.length > 0) {
    const { data: studentRows, error: studentError } = await supabase
      .from("student_profiles")
      .select("user_id, current_campus_id")
      .eq("institution_id", institutionId)
      .in("user_id", unresolved);
    if (!studentError) {
      const studentCampusIds = [
        ...new Set((studentRows ?? []).map((row) => row.current_campus_id).filter(Boolean)),
      ] as string[];
      const studentCampusNames = new Map<string, { name: string; code: string }>();
      if (studentCampusIds.length > 0) {
        const { data: nameRows } = await supabase
          .from("campuses")
          .select("id, name, code")
          .in("id", studentCampusIds);
        for (const campus of nameRows ?? []) {
          studentCampusNames.set(campus.id, {
            name: campus.name,
            code: String(campus.code ?? ""),
          });
        }
      }
      for (const row of studentRows ?? []) {
        if (!row.user_id || !row.current_campus_id || campusesByUser.has(row.user_id)) continue;
        const meta = studentCampusNames.get(row.current_campus_id);
        if (!meta) continue;
        campusesByUser.set(row.user_id, [
          { id: row.current_campus_id, code: meta.code, name: meta.name, displayOrder: 0 },
        ]);
      }
    }
  }

  return (users ?? []).map((user) => {
    const campuses = campusesByUser.get(user.id) ?? [];
    campuses.sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
    const campusName = formatAssignedCampusNames(campuses);
    const campus = campuses[0]
      ? {
          id: campuses[0].id,
          name: campusName === "Not assigned" ? campuses[0].name : campusName,
        }
      : null;
    const probe = authProbes.get(user.id) ?? {
      authLookupOk: false,
      invitedAt: null,
      emailConfirmedAt: null,
      lastSignInAt: null,
    };
    const invitation = derivePlatformUserInvitationStatus({
      authLookupOk: probe.authLookupOk,
      invitedAt: probe.invitedAt,
      emailConfirmedAt: probe.emailConfirmedAt,
      lastSignInAt: probe.lastSignInAt,
      latestInviteAudit: inviteAudits.get(user.id) ?? null,
    });
    return {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      phone: user.phone ?? null,
      status: user.status,
      invitation_status: invitation.status,
      invitation_status_label: invitation.label,
      institution_id: user.institution_id,
      institution_name: institution?.name ?? null,
      platform_roles: platformByUser.get(user.id) ?? [],
      module_access: accessByUser.get(user.id) ?? [],
      module_roles: moduleRolesByUser.get(user.id) ?? [],
      admissions_roles: admissionsByUser.get(user.id) ?? [],
      campus_id: campus?.id ?? null,
      campus_ids: campuses.map((item) => item.id),
      campus_name: campus?.name ?? null,
      data_class: dataClassByUser.get(user.id)?.dataClass ?? "UNKNOWN",
      data_class_evidence: dataClassByUser.get(user.id)?.evidence ?? null,
      created_at: user.created_at ?? null,
    };
  });
}

const DIRECTORY_ID_PAGE = 1000;
const DIRECTORY_IN_CHUNK = 100;

async function collectPagedIds(
  load: (from: number, to: number) => Promise<{ ids: Array<string | null>; error: { code?: string } | null }>,
): Promise<string[]> {
  const ids: string[] = [];
  for (let page = 0; page < 20; page += 1) {
    const from = page * DIRECTORY_ID_PAGE;
    const { ids: batch, error } = await load(from, from + DIRECTORY_ID_PAGE - 1);
    if (error) {
      logger.error("Operational campus directory page failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const id of batch) if (id) ids.push(id);
    if (batch.length < DIRECTORY_ID_PAGE) return ids;
  }
  throw new AppError("INTERNAL_ERROR", "The selected campus population could not be paged completely.");
}

async function selectedOperationalCampusId() {
  const view = await loadSuperAdminCampusView();
  return view?.selected?.id ?? null;
}

async function personCampusFacts(institutionId: string, userId: string) {
  const supabase = await createAuthenticatedServerClient();
  const [{ data: grants, error: grantError }, { data: student, error: studentError }] = await Promise.all([
    supabase
      .from("user_campus_access")
      .select("campus_id, effective_from, effective_to")
      .eq("institution_id", institutionId)
      .eq("user_id", userId)
      .eq("status", "ACTIVE"),
    supabase
      .from("student_profiles")
      .select("current_campus_id")
      .eq("institution_id", institutionId)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  if (grantError || studentError) {
    logger.error("Failed to resolve operational campus for user", {
      grants: grantError?.code,
      student: studentError?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const nowMs = Date.now();
  return {
    staffCampusIds: (grants ?? [])
      .filter((row) =>
        isCampusMembershipCurrentlyEffective(
          row as { effective_from?: string | null; effective_to?: string | null },
          nowMs,
        ),
      )
      .map((row) => row.campus_id)
      .filter(Boolean) as string[],
    studentCurrentCampusId: student?.current_campus_id ?? null,
  };
}

async function collectRoleCodeIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  roleCodes: string[],
): Promise<string[]> {
  if (roleCodes.length === 0) return [];
  const batches = await Promise.all(
    roleCodes.map(async (roleFilter) => {
      const [platformIds, moduleRoleIds, admissionsIds] = await Promise.all([
        collectPagedIds(async (from, to) => {
          const { data, error } = await supabase
            .from("user_roles")
            .select("user_id, roles!inner(code)")
            .eq("status", "ACTIVE")
            .eq("roles.code", roleFilter)
            .order("user_id", { ascending: true })
            .range(from, to);
          return { ids: (data ?? []).map((row) => row.user_id), error };
        }),
        collectPagedIds(async (from, to) => {
          const { data, error } = await supabase
            .from("user_module_roles")
            .select("user_id, roles!inner(code)")
            .eq("institution_id", institutionId)
            .eq("status", "ACTIVE")
            .eq("roles.code", roleFilter)
            .order("user_id", { ascending: true })
            .range(from, to);
          return { ids: (data ?? []).map((row) => row.user_id), error };
        }),
        collectPagedIds(async (from, to) => {
          const { data, error } = await supabase
            .from("admissions_staff_memberships")
            .select("user_id")
            .eq("institution_id", institutionId)
            .eq("status", "ACTIVE")
            .eq("role_code", roleFilter)
            .order("user_id", { ascending: true })
            .range(from, to);
          return { ids: (data ?? []).map((row) => row.user_id), error };
        }),
      ]);
      return mergeOperationalUserIds(platformIds, [...moduleRoleIds, ...admissionsIds]);
    }),
  );
  return [...mergeOperationalUserIds([], batches.flatMap((set) => [...set]))];
}

async function collectModuleAccessIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  moduleCode: OsModule,
): Promise<string[]> {
  return collectPagedIds(async (from, to) => {
    const { data, error } = await supabase
      .from("user_module_access")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("module", moduleCode)
      .eq("status", "ACTIVE")
      .order("user_id", { ascending: true })
      .range(from, to);
    return { ids: (data ?? []).map((row) => row.user_id), error };
  });
}

async function collectAnyAdmissionsMembershipIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
): Promise<string[]> {
  return collectPagedIds(async (from, to) => {
    const { data, error } = await supabase
      .from("admissions_staff_memberships")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("user_id", { ascending: true })
      .range(from, to);
    return { ids: (data ?? []).map((row) => row.user_id), error };
  });
}

async function collectInstitutionUserIds(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
): Promise<string[]> {
  return collectPagedIds(async (from, to) => {
    const { data, error } = await supabase
      .from("users")
      .select("id")
      .eq("institution_id", institutionId)
      .order("id", { ascending: true })
      .range(from, to);
    return { ids: (data ?? []).map((row) => row.id), error };
  });
}

async function resolveCategoryCandidateIds(input: {
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
  institutionId: string;
  category: UserDirectoryCategory;
  campusScopedIds: Set<string> | null;
}): Promise<Set<string> | null> {
  const { supabase, institutionId, category, campusScopedIds } = input;
  if (category === "all") return campusScopedIds;

  let categoryIds: Set<string>;
  if (category === "gsa") {
    categoryIds = mergeOperationalUserIds(
      await collectRoleCodeIds(supabase, institutionId, ["GLOBAL_SUPER_ADMIN", "SUPER_ADMIN"]),
      [],
    );
  } else if (category === "module-admins") {
    categoryIds = mergeOperationalUserIds(
      await collectRoleCodeIds(supabase, institutionId, ["MODULE_ADMIN"]),
      [],
    );
  } else if (category === "admissions") {
    const [membershipIds, accessIds] = await Promise.all([
      collectAnyAdmissionsMembershipIds(supabase, institutionId),
      collectModuleAccessIds(supabase, institutionId, "ADMISSIONS"),
    ]);
    categoryIds = mergeOperationalUserIds(membershipIds, accessIds);
  } else if (category === "academics") {
    categoryIds = mergeOperationalUserIds(
      await collectModuleAccessIds(supabase, institutionId, "ACADEMICS"),
      [],
    );
  } else if (category === "placement") {
    const [accessIds, roleIds] = await Promise.all([
      collectModuleAccessIds(supabase, institutionId, "PLACEMENTS"),
      collectRoleCodeIds(supabase, institutionId, ["PLACEMENT_COORDINATOR"]),
    ]);
    categoryIds = mergeOperationalUserIds(accessIds, roleIds);
  } else if (category === "faculty") {
    categoryIds = mergeOperationalUserIds(
      await collectRoleCodeIds(supabase, institutionId, ["FACULTY", "FACULTY_COORDINATOR"]),
      [],
    );
  } else if (category === "students") {
    categoryIds = mergeOperationalUserIds(
      await collectRoleCodeIds(supabase, institutionId, ["STUDENT"]),
      [],
    );
  } else {
    const [allIds, gsa, admins, admissions, academics, placement, faculty, students] =
      await Promise.all([
        campusScopedIds
          ? Promise.resolve([...campusScopedIds])
          : collectInstitutionUserIds(supabase, institutionId),
        collectRoleCodeIds(supabase, institutionId, ["GLOBAL_SUPER_ADMIN", "SUPER_ADMIN"]),
        collectRoleCodeIds(supabase, institutionId, ["MODULE_ADMIN"]),
        collectAnyAdmissionsMembershipIds(supabase, institutionId).then(async (ids) =>
          mergeOperationalUserIds(ids, await collectModuleAccessIds(supabase, institutionId, "ADMISSIONS")),
        ),
        collectModuleAccessIds(supabase, institutionId, "ACADEMICS"),
        Promise.all([
          collectModuleAccessIds(supabase, institutionId, "PLACEMENTS"),
          collectRoleCodeIds(supabase, institutionId, ["PLACEMENT_COORDINATOR"]),
        ]).then(([a, b]) => mergeOperationalUserIds(a, b)),
        collectRoleCodeIds(supabase, institutionId, ["FACULTY", "FACULTY_COORDINATOR"]),
        collectRoleCodeIds(supabase, institutionId, ["STUDENT"]),
      ]);
    const excluded = new Set<string>([
      ...gsa,
      ...admins,
      ...admissions,
      ...academics,
      ...placement,
      ...faculty,
      ...students,
    ]);
    categoryIds = new Set(allIds.filter((id) => !excluded.has(id)));
  }

  if (!campusScopedIds) return categoryIds;
  return new Set([...categoryIds].filter((id) => campusScopedIds.has(id)));
}

export async function countOperationalUsersByCategory(): Promise<UserDirectoryCategoryCount> {
  const session = await requireGlobalSuperAdmin();
  const institutionId = session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const campusId = await selectedOperationalCampusId();

  let campusScopedIds: Set<string> | null = null;
  if (campusId) {
    const [staffIds, studentIds] = await Promise.all([
      collectPagedIds(async (from, to) => {
        const { data, error } = await supabase
          .from("user_campus_access")
          .select("user_id")
          .eq("institution_id", institutionId)
          .eq("campus_id", campusId)
          .eq("status", "ACTIVE")
          .order("user_id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.user_id), error };
      }),
      collectPagedIds(async (from, to) => {
        const { data, error } = await supabase
          .from("student_profiles")
          .select("user_id")
          .eq("institution_id", institutionId)
          .eq("current_campus_id", campusId)
          .order("user_id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.user_id), error };
      }),
    ]);
    campusScopedIds = mergeOperationalUserIds(staffIds, studentIds);
  }

  const categories: UserDirectoryCategory[] = [
    "all",
    "gsa",
    "module-admins",
    "admissions",
    "academics",
    "placement",
    "faculty",
    "students",
    "other",
  ];
  const counts = {} as UserDirectoryCategoryCount;
  for (const category of categories) {
    if (category === "all") {
      if (campusScopedIds) {
        counts.all = campusScopedIds.size;
      } else {
        const { count, error } = await supabase
          .from("users")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId);
        if (error) {
          logger.error("Failed to count platform users", { code: error.code });
          throw new AppError("INTERNAL_ERROR");
        }
        counts.all = count ?? 0;
      }
      continue;
    }
    const ids = await resolveCategoryCandidateIds({
      supabase,
      institutionId,
      category,
      campusScopedIds,
    });
    counts[category] = ids?.size ?? 0;
  }
  return counts;
}

const DIRECTORY_USER_SELECT = "id, email, full_name, phone, status, institution_id, created_at";
const DIRECTORY_PREFIX_PAGE = 1000;
const DIRECTORY_FILTER_CONCURRENCY = 8;
const DIRECTORY_PAGE_RPC = "page_operational_users_directory";
const DIRECTORY_CAMPUS_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type DirectorySlimRow = {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  status: string;
  institution_id: string;
  created_at: string | null;
};

type UsersDirectoryQuery = PromiseLike<{
  data: unknown;
  error: { code?: string } | null;
  count: number | null;
}> & {
  eq: (column: string, value: string) => UsersDirectoryQuery;
  in: (column: string, values: string[]) => UsersDirectoryQuery;
  or: (filters: string) => UsersDirectoryQuery;
  not: (column: string, operator: string, value: string) => UsersDirectoryQuery;
  order: (column: string, options: { ascending: boolean }) => UsersDirectoryQuery;
  range: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown; error: { code?: string } | null; count: number | null }>;
};

function asUsersDirectoryQuery(query: unknown): UsersDirectoryQuery {
  return query as UsersDirectoryQuery;
}

function readDirectoryRows(data: unknown): DirectorySlimRow[] {
  if (!Array.isArray(data)) return [];
  return data.map((entry) => {
    if (!entry || typeof entry !== "object") throw new AppError("INTERNAL_ERROR");
    const row = entry as Record<string, unknown>;
    if (
      typeof row.id !== "string" ||
      typeof row.email !== "string" ||
      typeof row.full_name !== "string" ||
      typeof row.status !== "string" ||
      typeof row.institution_id !== "string"
    ) {
      throw new AppError("INTERNAL_ERROR");
    }
    return {
      id: row.id,
      email: row.email,
      full_name: row.full_name,
      phone: typeof row.phone === "string" ? row.phone : null,
      status: row.status,
      institution_id: row.institution_id,
      created_at: typeof row.created_at === "string" ? row.created_at : null,
    };
  });
}

async function resolveUserScopeOptions(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId?: string,
  actorUserId?: string,
) {
  return resolveInstitutionalUserScopeOptions(supabase, institutionId, actorUserId);
}

function applyDirectoryScope(
  query: UsersDirectoryQuery,
  input: {
    institutionId: string;
    status: string;
    searchOr: string | null;
    ids?: readonly string[];
    clauses: readonly DirectoryRelationClause[];
    storedDataClass: boolean;
    columnPresent?: boolean;
    actorDataClass?: DataClass | null;
    dataClass?: string;
  },
): UsersDirectoryQuery {
  let next = query.eq("institution_id", input.institutionId);
  const explicitDataClass =
    input.dataClass && input.dataClass !== "ALL" ? input.dataClass.toUpperCase() : null;
  if (explicitDataClass && input.columnPresent) {
    // Explicit GSA filter respects Postgres RLS (`users_restrict_same_data_class`) while
    // letting a REAL GSA filter directly for UNKNOWN or REAL accounts.
    next = next.eq("data_class", explicitDataClass);
  } else {
    next = applyInstitutionalUserScope(next, {
      storedDataClass: input.storedDataClass,
      columnPresent: input.columnPresent,
      actorDataClass: input.actorDataClass,
    });
  }
  if (input.ids) next = next.in("id", [...input.ids]);
  if (input.status && input.status !== "ALL") next = next.eq("status", input.status);
  if (input.searchOr) next = next.or(input.searchOr);
  for (const filter of directoryClauseFilters(input.clauses, input.institutionId)) {
    next = next.eq(filter.column, filter.value);
  }
  return next;
}

function openDirectoryQuery(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  clauses: readonly DirectoryRelationClause[],
  mode: "page" | "count",
): UsersDirectoryQuery {
  const select = directoryRelationshipSelect(clauses, mode === "count" ? "id" : DIRECTORY_USER_SELECT);
  return asUsersDirectoryQuery(
    supabase.from("users").select(select, mode === "count" ? { count: "exact", head: true } : undefined),
  );
}

/**
 * One institution-scoped page. Exact count is requested once; an out-of-range
 * page is re-read without a second count. Relationship clauses, when present,
 * are inner joins so Postgres applies the limit.
 */
async function loadDirectoryWindow(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: {
    institutionId: string;
    status: string;
    dataClass?: string;
    searchOr: string | null;
    sort: IssmDataTableSortState;
    page: number;
    pageSize: number;
    ids?: readonly string[];
    clauses?: readonly DirectoryRelationClause[];
    scopeOptions?: { storedDataClass: boolean; columnPresent: boolean; actorDataClass: DataClass | null };
    actorUserId?: string;
  },
) {
  const clauses = input.clauses ?? [];
  const { storedDataClass, columnPresent, actorDataClass } =
    input.scopeOptions ??
    (await resolveUserScopeOptions(supabase, input.institutionId, input.actorUserId));
  const bounds = operationalPageBounds(input.page, input.pageSize, USERS_DIRECTORY_MAX_PAGE_SIZE);
  const run = (from: number, to: number, withCount: boolean) => {
    const order = usersDirectoryOrderColumns(input.sort);
    const query = asUsersDirectoryQuery(
      supabase
        .from("users")
        .select(
          directoryRelationshipSelect(clauses, DIRECTORY_USER_SELECT),
          withCount ? { count: "exact" } : undefined,
        ),
    );
    return applyDirectoryScope(query, {
      institutionId: input.institutionId,
      status: input.status,
      dataClass: input.dataClass,
      searchOr: input.searchOr,
      ids: input.ids,
      clauses,
      storedDataClass,
      columnPresent,
      actorDataClass,
    })
      .order(order.column, { ascending: order.ascending })
      .order("id", { ascending: true })
      .range(from, to);
  };

  const first = await run(bounds.from, bounds.from + bounds.pageSize - 1, true);
  if (first.error) {
    logger.error("Failed to page platform users", { code: first.error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const total = first.count ?? 0;
  const meta = buildIssmServerPageMeta(total, bounds.page, bounds.pageSize);
  if (meta.page === bounds.page) {
    return { rows: readDirectoryRows(first.data), total, page: meta.page, pageSize: meta.pageSize };
  }
  const corrected = operationalPageBounds(meta.page, meta.pageSize, USERS_DIRECTORY_MAX_PAGE_SIZE);
  const second = await run(corrected.from, corrected.from + corrected.pageSize - 1, false);
  if (second.error) {
    logger.error("Failed to page platform users", { code: second.error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return { rows: readDirectoryRows(second.data), total, page: meta.page, pageSize: meta.pageSize };
}

function toDirectoryPage(
  window: { rows: Parameters<typeof enrichDirectoryUsers>[1]; total: number; page: number; pageSize: number },
  items: PlatformUserDirectoryRow[],
): PlatformUserPage {
  return {
    items,
    page: window.page,
    pageSize: window.pageSize,
    total: window.total,
    totalPages: Math.max(1, Math.ceil(window.total / window.pageSize)),
  };
}

async function mapPool<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      results[index] = await run(item);
    }
  });
  await Promise.all(workers);
  return results;
}

function clauseSetKey(clauses: readonly DirectoryRelationClause[]): string {
  return clauses.map((clause) => directoryClauseKey(clause)).sort().join("|");
}

function clausesCover(larger: readonly DirectoryRelationClause[], smaller: readonly DirectoryRelationClause[]): boolean {
  const keys = new Set(larger.map((clause) => directoryClauseKey(clause)));
  return smaller.every((clause) => keys.has(directoryClauseKey(clause)));
}

async function countDirectoryClauses(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: {
    institutionId: string;
    status: string;
    dataClass?: string;
    searchOr: string | null;
    clauses: readonly DirectoryRelationClause[];
    scopeOptions?: { storedDataClass: boolean; columnPresent: boolean; actorDataClass: DataClass | null };
  },
): Promise<number> {
  const prepared = prepareDirectoryClauses(input.clauses);
  if (!prepared) return 0;
  const { storedDataClass, columnPresent, actorDataClass } =
    input.scopeOptions ?? (await resolveUserScopeOptions(supabase, input.institutionId));
  const { count, error } = await applyDirectoryScope(openDirectoryQuery(supabase, prepared, "count"), {
    institutionId: input.institutionId,
    status: input.status,
    dataClass: input.dataClass,
    searchOr: input.searchOr,
    clauses: prepared,
    storedDataClass,
    columnPresent,
    actorDataClass,
  });
  if (error) {
    logger.error("Failed to count filtered platform users", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return count ?? 0;
}

/**
 * Inclusion-exclusion over the same institution, status, and search on every
 * term. Smaller intersections run first so an empty term skips its supersets.
 */
async function sumDirectoryFilterCount(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: {
    institutionId: string;
    status: string;
    dataClass?: string;
    searchOr: string | null;
    queries: readonly SignedDirectoryQuery[];
    scopeOptions?: { storedDataClass: boolean; columnPresent: boolean; actorDataClass: DataClass | null };
  },
): Promise<{ total: number; byKey: Map<string, number> }> {
  const known: Array<{ clauses: DirectoryRelationClause[]; count: number }> = [];
  const byKey = new Map<string, number>();
  const ordered = [...input.queries].sort((left, right) => left.clauses.length - right.clauses.length);
  let total = 0;
  let index = 0;
  while (index < ordered.length) {
    const size = ordered[index]?.clauses.length ?? 0;
    const wave: SignedDirectoryQuery[] = [];
    while (index < ordered.length && ordered[index].clauses.length === size) {
      const query = ordered[index];
      if (query) wave.push(query);
      index += 1;
    }
    const counts = await mapPool(wave, DIRECTORY_FILTER_CONCURRENCY, async (query) => {
      const key = clauseSetKey(query.clauses);
      const existing = byKey.get(key);
      if (existing != null) return existing;
      const coveredByEmpty = known.some(
        (item) => item.count === 0 && item.clauses.length > 0 && clausesCover(query.clauses, item.clauses),
      );
      if (coveredByEmpty) return 0;
      return countDirectoryClauses(supabase, {
        ...input,
        clauses: query.clauses,
        scopeOptions: input.scopeOptions,
      });
    });
    wave.forEach((query, waveIndex) => {
      const key = clauseSetKey(query.clauses);
      if (byKey.has(key)) return;
      const count = counts[waveIndex] ?? 0;
      known.push({ clauses: query.clauses, count });
      byKey.set(key, count);
      total += query.sign * count;
    });
  }
  return { total, byKey };
}

async function fetchDirectoryPrefix(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: {
    institutionId: string;
    status: string;
    dataClass?: string;
    searchOr: string | null;
    sort: IssmDataTableSortState;
    clauses: readonly DirectoryRelationClause[];
    limit: number;
    scopeOptions?: { storedDataClass: boolean; columnPresent: boolean; actorDataClass: DataClass | null };
  },
): Promise<DirectorySlimRow[]> {
  const prepared = prepareDirectoryClauses(input.clauses);
  if (!prepared || input.limit <= 0) return [];
  const { storedDataClass, columnPresent, actorDataClass } =
    input.scopeOptions ?? (await resolveUserScopeOptions(supabase, input.institutionId));
  const rows: DirectorySlimRow[] = [];
  let from = 0;
  while (rows.length < input.limit) {
    const size = Math.min(DIRECTORY_PREFIX_PAGE, input.limit - rows.length);
    const order = usersDirectoryOrderColumns(input.sort);
    const query = asUsersDirectoryQuery(
      supabase.from("users").select(directoryRelationshipSelect(prepared, DIRECTORY_USER_SELECT)),
    );
    const { data, error } = await applyDirectoryScope(query, {
      institutionId: input.institutionId,
      status: input.status,
      dataClass: input.dataClass,
      searchOr: input.searchOr,
      clauses: prepared,
      storedDataClass,
      columnPresent,
      actorDataClass,
    })
      .order(order.column, { ascending: order.ascending })
      .order("id", { ascending: true })
      .range(from, from + size - 1);
    if (error) {
      logger.error("Failed to page filtered platform users", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    const batch = Array.isArray(data) ? data : [];
    rows.push(...readDirectoryRows(batch));
    if (batch.length < size) break;
    from += batch.length;
  }
  return rows;
}

function missingDirectoryPageRpc(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const message = error.message?.toLowerCase() ?? "";
  return message.includes(DIRECTORY_PAGE_RPC) && message.includes("does not exist");
}

/**
 * One session-scoped page when page_operational_users_directory is deployed.
 * Returns null only when that function is not in the database yet.
 */
async function pageDirectoryThroughRpc(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: {
    institutionId: string;
    campusIds: readonly string[];
    status: string;
    moduleFilter: string;
    roleFilter: string;
    search: string;
    sort: IssmDataTableSortState;
    requestedPage: number;
    pageSize: number;
  },
): Promise<PlatformUserPage | null> {
  if (input.campusIds.some((campusId) => !DIRECTORY_CAMPUS_UUID.test(campusId))) return null;
  const bounds = operationalPageBounds(input.requestedPage, input.pageSize, USERS_DIRECTORY_MAX_PAGE_SIZE);
  const order = usersDirectoryOrderColumns(input.sort);

  const load = async (offset: number, limit: number) => {
    const { data, error } = await supabase.rpc(DIRECTORY_PAGE_RPC, {
      p_status: input.status,
      p_search: input.search,
      p_campus_ids: input.campusIds.length > 0 ? [...input.campusIds] : null,
      p_module: input.moduleFilter,
      p_role: input.roleFilter,
      p_sort_column: order.column,
      p_sort_ascending: order.ascending,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) {
      if (missingDirectoryPageRpc(error)) return null;
      if (error.code === "42501") throw new AppError("FORBIDDEN");
      logger.error("Users directory page function failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    const records = Array.isArray(data) ? data : data == null ? [] : [data];
    const total = Number((records[0] as { total_count?: unknown } | undefined)?.total_count ?? 0);
    const rows = readDirectoryRows(
      records.filter((record) => {
        const id = (record as { id?: unknown } | null)?.id;
        return typeof id === "string" && id.length > 0;
      }),
    );
    return { rows, total: Number.isFinite(total) ? total : 0 };
  };

  const first = await load(bounds.from, bounds.pageSize);
  if (!first) return null;
  const meta = buildIssmServerPageMeta(first.total, bounds.page, bounds.pageSize);
  const window =
    meta.page === bounds.page
      ? { ...first, page: meta.page, pageSize: meta.pageSize }
      : await (async () => {
          const corrected = operationalPageBounds(meta.page, meta.pageSize, USERS_DIRECTORY_MAX_PAGE_SIZE);
          const second = await load(corrected.from, corrected.pageSize);
          if (!second) throw new AppError("INTERNAL_ERROR");
          return { ...second, page: meta.page, pageSize: meta.pageSize };
        })();
  return toDirectoryPage(window, await enrichDirectoryUsers(input.institutionId, window.rows));
}

async function pageRelationshipDirectory(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  input: {
    institutionId: string;
    actorUserId?: string;
    campusId: string | null;
    campusFilter: string | undefined;
    status: string;
    dataClass: string;
    moduleFilter: string;
    roleFilter: string;
    search: string;
    searchOr: string | null;
    sort: IssmDataTableSortState;
    requestedPage: number;
    pageSize: number;
  },
): Promise<PlatformUserPage> {
  const campusIds = directoryCampusIds(input.campusId, input.campusFilter);
  const rpcPage =
    input.dataClass === "ALL"
      ? await pageDirectoryThroughRpc(supabase, {
          institutionId: input.institutionId,
          campusIds,
          status: input.status,
          moduleFilter: input.moduleFilter,
          roleFilter: input.roleFilter,
          search: input.search,
          sort: input.sort,
          requestedPage: input.requestedPage,
          pageSize: input.pageSize,
        })
      : null;
  if (rpcPage) return rpcPage;

  const plan = planDirectoryFilter({
    campusIds,
    module: input.moduleFilter,
    role: input.roleFilter,
    moduleCodes: OS_MODULES,
  });
  const bounds = operationalPageBounds(input.requestedPage, input.pageSize, USERS_DIRECTORY_MAX_PAGE_SIZE);
  if (plan.branches.length === 0) {
    return { items: [], page: 1, pageSize: bounds.pageSize, total: 0, totalPages: 1 };
  }
  if (plan.counts.length > DIRECTORY_FILTER_QUERY_CAP) {
    logger.error("Users directory filter exceeded the bounded count plan", { counts: plan.counts.length });
    throw new AppError("INTERNAL_ERROR");
  }

  const scopeOptions = await resolveUserScopeOptions(
    supabase,
    input.institutionId,
    input.actorUserId,
  );

  if (plan.branches.length === 1) {
    const window = await loadDirectoryWindow(supabase, {
      institutionId: input.institutionId,
      status: input.status,
      dataClass: input.dataClass,
      searchOr: input.searchOr,
      sort: input.sort,
      page: input.requestedPage,
      pageSize: input.pageSize,
      clauses: plan.branches[0] ?? [],
      scopeOptions,
    });
    return toDirectoryPage(window, await enrichDirectoryUsers(input.institutionId, window.rows));
  }

  const counted = await sumDirectoryFilterCount(supabase, {
    institutionId: input.institutionId,
    status: input.status,
    dataClass: input.dataClass,
    searchOr: input.searchOr,
    queries: plan.counts,
    scopeOptions,
  });
  if (counted.total < 0) {
    logger.error("Users directory filter count was negative");
    throw new AppError("INTERNAL_ERROR");
  }
  if (counted.total === 0) {
    return { items: [], page: 1, pageSize: bounds.pageSize, total: 0, totalPages: 1 };
  }
  const meta = buildIssmServerPageMeta(counted.total, bounds.page, bounds.pageSize);
  const activeBranches = plan.branches.filter((clauses) => counted.byKey.get(clauseSetKey(clauses)) !== 0);
  const groups = await mapPool(activeBranches, DIRECTORY_FILTER_CONCURRENCY, (clauses) =>
    fetchDirectoryPrefix(supabase, {
      institutionId: input.institutionId,
      status: input.status,
      dataClass: input.dataClass,
      searchOr: input.searchOr,
      sort: input.sort,
      clauses,
      limit: meta.to,
      scopeOptions,
    }),
  );
  const ordered = mergeOrderedDirectoryRows(
    groups,
    (left, right) => compareUsersDirectoryStorageOrder(left, right, input.sort),
    meta.to,
  );
  const start = Math.max(0, meta.from - 1);
  return {
    items: await enrichDirectoryUsers(input.institutionId, ordered.slice(start, start + meta.pageSize)),
    page: meta.page,
    pageSize: meta.pageSize,
    total: counted.total,
    totalPages: meta.totalPages,
  };
}

export async function listOperationalPlatformUsers(input?: {
  page?: number;
  pageSize?: number;
  q?: string;
  status?: string;
  dataClass?: string;
  module?: string;
  role?: string;
  category?: string;
  campusFilter?: string;
  ignoreSidebarCampus?: boolean;
  sortKey?: string | null;
  sortDirection?: "asc" | "desc" | null;
}): Promise<PlatformUserPage> {
  const session = await requireGlobalSuperAdmin();
  const institutionId = session.user.institution_id;
  const directoryQuery = parseUsersDirectoryQuery({
    page: input?.page,
    pageSize: input?.pageSize,
    search: input?.q,
    sortKey: input?.sortKey,
    sortDirection: input?.sortDirection,
    status: input?.status,
    module: input?.module,
    role: input?.role,
    dataClass: input?.dataClass,
  });
  const pageSize = directoryQuery.pageSize;
  const requestedPage = directoryQuery.page;
  const searchOr = postgrestIlikeOr([...USERS_DIRECTORY_SEARCH_COLUMNS], directoryQuery.search);
  const sort = directoryQuery.sort;
  const category = parseUserDirectoryCategory(input?.category);

  const supabase = await createAuthenticatedServerClient();
  const campusId = input?.ignoreSidebarCampus ? null : await selectedOperationalCampusId();
  const status = directoryQuery.status;
  const dataClass = directoryQuery.dataClass;
  const moduleFilter = directoryQuery.module;
  const roleFilter = directoryQuery.role;
  const campusFilter = input?.campusFilter?.trim();
  const specialCampusFilter =
    campusFilter === "BOTH" || campusFilter === "NONE" ? campusFilter : null;

  // Campus, module, and role filters stay in SQL. Category exclusions and special
  // multi/none campus filters resolve exact candidate sets before pagination.
  if (category === "all" && !specialCampusFilter) {
    return pageRelationshipDirectory(supabase, {
      institutionId,
      actorUserId: session.user.id,
      campusId,
      campusFilter,
      status,
      dataClass,
      moduleFilter,
      roleFilter,
      search: directoryQuery.search,
      searchOr,
      sort,
      requestedPage,
      pageSize,
    });
  }

  let candidateIds: Set<string> | null = null;
  if (campusId) {
    const [staffIds, studentIds] = await Promise.all([
      collectPagedIds(async (from, to) => {
        const { data, error } = await supabase
          .from("user_campus_access")
          .select("user_id")
          .eq("institution_id", institutionId)
          .eq("campus_id", campusId)
          .eq("status", "ACTIVE")
          .order("user_id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.user_id), error };
      }),
      collectPagedIds(async (from, to) => {
        const { data, error } = await supabase
          .from("student_profiles")
          .select("user_id")
          .eq("institution_id", institutionId)
          .eq("current_campus_id", campusId)
          .order("user_id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.user_id), error };
      }),
    ]);
    candidateIds = mergeOperationalUserIds(staffIds, studentIds);
  }

  if (moduleFilter && moduleFilter !== "ALL" && isOsModule(moduleFilter)) {
    const moduleIds = await collectPagedIds(async (from, to) => {
      const { data, error } = await supabase
        .from("user_module_access")
        .select("user_id")
        .eq("institution_id", institutionId)
        .eq("module", moduleFilter)
        .eq("status", "ACTIVE")
        .order("user_id", { ascending: true })
        .range(from, to);
      return { ids: (data ?? []).map((row) => row.user_id), error };
    });
    const allowed = new Set(moduleIds);
    candidateIds = candidateIds
      ? new Set([...candidateIds].filter((id) => allowed.has(id)))
      : allowed;
  }

  if (roleFilter && roleFilter !== "ALL") {
    const allowed = mergeOperationalUserIds(
      await collectRoleCodeIds(supabase, institutionId, [roleFilter]),
      [],
    );
    if (!candidateIds) candidateIds = allowed;
    else candidateIds = new Set([...candidateIds].filter((id) => allowed.has(id)));
  }

  if (category !== "all") {
    const categoryIds = await resolveCategoryCandidateIds({
      supabase,
      institutionId,
      category,
      campusScopedIds: candidateIds,
    });
    candidateIds = categoryIds;
  }

  if (specialCampusFilter === "BOTH") {
    const { data: activeCampuses, error: activeCampusesError } = await supabase
      .from("campuses")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE");
    if (activeCampusesError) {
      logger.error("Failed to load active campuses for Both Campuses filter", {
        code: activeCampusesError.code,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    const activeCampusIdSet = new Set((activeCampuses ?? []).map((row) => row.id));
    const campusesByUser = new Map<string, Set<string>>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("user_campus_access")
        .select("user_id, campus_id")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .order("user_id", { ascending: true })
        .range(from, from + 999);
      if (error) {
        logger.error("Failed to load active campus memberships for Both Campuses filter", {
          code: error.code,
        });
        throw new AppError("INTERNAL_ERROR");
      }
      for (const row of data ?? []) {
        if (!activeCampusIdSet.has(row.campus_id)) continue;
        let set = campusesByUser.get(row.user_id);
        if (!set) {
          set = new Set<string>();
          campusesByUser.set(row.user_id, set);
        }
        set.add(row.campus_id);
      }
      if ((data?.length ?? 0) < 1000) break;
    }
    const bothIds = new Set<string>();
    for (const [uid, set] of campusesByUser.entries()) {
      if (set.size >= 2) bothIds.add(uid);
    }
    candidateIds = candidateIds
      ? new Set([...candidateIds].filter((id) => bothIds.has(id)))
      : bothIds;
  } else if (specialCampusFilter === "NONE") {
    if (campusId) {
      const bounds = operationalPageBounds(requestedPage, pageSize, USERS_DIRECTORY_MAX_PAGE_SIZE);
      return { items: [], page: 1, pageSize: bounds.pageSize, total: 0, totalPages: 1 };
    }
    const [assignedStaffIds, assignedStudentIds] = await Promise.all([
      collectPagedIds(async (from, to) => {
        const { data, error } = await supabase
          .from("user_campus_access")
          .select("user_id")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .order("user_id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.user_id), error };
      }),
      collectPagedIds(async (from, to) => {
        const { data, error } = await supabase
          .from("student_profiles")
          .select("user_id")
          .eq("institution_id", institutionId)
          .not("current_campus_id", "is", null)
          .order("user_id", { ascending: true })
          .range(from, to);
        return { ids: (data ?? []).map((row) => row.user_id), error };
      }),
    ]);
    const assignedIds = mergeOperationalUserIds(assignedStaffIds, assignedStudentIds);
    const allInstitutionUsers = await collectPagedIds(async (from, to) => {
      const { data, error } = await supabase
        .from("users")
        .select("id")
        .eq("institution_id", institutionId)
        .order("id", { ascending: true })
        .range(from, to);
      return { ids: (data ?? []).map((row) => row.id), error };
    });
    const unassignedIds = new Set(
      allInstitutionUsers.filter((id) => !assignedIds.has(id)),
    );
    candidateIds = candidateIds
      ? new Set([...candidateIds].filter((id) => unassignedIds.has(id)))
      : unassignedIds;
  } else if (campusFilter && campusFilter !== "ALL") {
    const campusUsers = await collectPagedIds(async (from, to) => {
      const { data, error } = await supabase
        .from("user_campus_access")
        .select("user_id")
        .eq("institution_id", institutionId)
        .eq("campus_id", campusFilter)
        .eq("status", "ACTIVE")
        .order("user_id", { ascending: true })
        .range(from, to);
      return { ids: (data ?? []).map((row) => row.user_id), error };
    });
    const studentCampus = await collectPagedIds(async (from, to) => {
      const { data, error } = await supabase
        .from("student_profiles")
        .select("user_id")
        .eq("institution_id", institutionId)
        .eq("current_campus_id", campusFilter)
        .order("user_id", { ascending: true })
        .range(from, to);
      return { ids: (data ?? []).map((row) => row.user_id), error };
    });
    const allowed = mergeOperationalUserIds(campusUsers, studentCampus);
    if (!candidateIds) candidateIds = allowed;
    else candidateIds = new Set([...candidateIds].filter((id) => allowed.has(id)));
  }

  if (candidateIds && candidateIds.size === 0) {
    const bounds = operationalPageBounds(requestedPage, pageSize, USERS_DIRECTORY_MAX_PAGE_SIZE);
    return { items: [], page: 1, pageSize: bounds.pageSize, total: 0, totalPages: 1 };
  }

  // Category views other than All still resolve an id set. Sets that fit one
  // IN list are ranged in SQL. Larger category sets load slim rows, then window.
  if (!candidateIds || candidateIds.size <= DIRECTORY_IN_CHUNK) {
    const window = await loadDirectoryWindow(supabase, {
      institutionId,
      status,
      dataClass,
      searchOr,
      sort,
      page: requestedPage,
      pageSize,
      ids: candidateIds ? [...candidateIds] : undefined,
      actorUserId: session.user.id,
    });
    return toDirectoryPage(window, await enrichDirectoryUsers(institutionId, window.rows));
  }

  const ids = [...candidateIds];
  const userScopeOptions = await resolveUserScopeOptions(supabase, institutionId, session.user.id);
  const matched: Array<{
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
    status: string;
    institution_id: string;
    created_at: string | null;
  }> = [];
  for (let index = 0; index < ids.length; index += DIRECTORY_IN_CHUNK) {
    const chunk = ids.slice(index, index + DIRECTORY_IN_CHUNK);
    const baseQuery = supabase
      .from("users")
      .select(DIRECTORY_USER_SELECT)
      .eq("institution_id", institutionId)
      .in("id", chunk);
    let query =
      dataClass !== "ALL" && userScopeOptions.columnPresent
        ? baseQuery.eq("data_class", dataClass)
        : applyInstitutionalUserScope(baseQuery, userScopeOptions);
    if (status && status !== "ALL") query = query.eq("status", status);
    if (searchOr) query = query.or(searchOr);
    const { data, error } = await query;
    if (error) {
      logger.error("Failed to load operational campus users", { code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    matched.push(
      ...(data ?? []).map((row) => ({
        ...row,
        phone: row.phone ?? null,
        created_at: row.created_at ?? null,
      })),
    );
  }
  matched.sort((left, right) => compareUsersDirectoryRows(left, right, sort));
  const paged = pageOperationalRows(matched, requestedPage, pageSize, USERS_DIRECTORY_MAX_PAGE_SIZE);
  return {
    ...paged,
    items: await enrichDirectoryUsers(institutionId, paged.items),
  };
}

export async function getPlatformUserDetail(userId: string): Promise<PlatformUserDetail> {
  const session = await requireGlobalSuperAdmin();
  await assertSameInstitution(session.user.institution_id, userId);
  const selectedCampusId = await selectedOperationalCampusId();
  if (selectedCampusId) {
    const facts = await personCampusFacts(session.user.institution_id, userId);
    const included = operationalPersonIncluded({
      staffCampusIds: facts.staffCampusIds,
      studentCurrentCampusId: facts.studentCurrentCampusId,
      selectedCampusId,
    });
    if (!included) throw new AppError("NOT_FOUND", "User not found.");
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: user, error } = await supabase
    .from("users")
    .select("id, email, full_name, phone, status, institution_id, created_at")
    .eq("institution_id", session.user.institution_id)
    .eq("id", userId)
    .maybeSingle();
  if (error) {
    logger.error("Failed to load platform user", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const row = user ? (await enrichDirectoryUsers(session.user.institution_id, [user]))[0] : undefined;
  if (!row) throw new AppError("NOT_FOUND", "User not found.");

  const modules = OS_MODULES.map((module) => ({
    module,
    access: row.module_access.includes(module),
    roles: row.module_roles.filter((item) => item.module === module).map((item) => item.role),
    admissionsRoles: module === "ADMISSIONS" ? row.admissions_roles : [],
  }));

  const { data: rawAuditRows } = await supabase
    .from("audit_logs")
    .select("id, created_at, action, entity_type, entity_id, actor_user_id, metadata, before_json, after_json")
    .eq("institution_id", session.user.institution_id)
    .eq("entity_id", userId)
    .in("action", [
      "MODULE_ACCESS_GRANTED",
      "MODULE_ACCESS_REVOKED",
      "MODULE_ADMIN_ASSIGNED",
      "MODULE_ADMIN_REVOKED",
      "USER_STATUS_CHANGED",
      "PLATFORM_USER_INVITED",
      "USER_CAMPUS_ASSIGNED",
      "USER_CAMPUS_REASSIGNED",
      "USER_CAMPUS_ACCESS_CLOSED",
    ])
    .order("created_at", { ascending: false })
    .limit(5);

  const auditRows = await filterAuditLogsByDataClass(
    supabase,
    rawAuditRows ?? [],
    session.user.id,
  );

  const recentAccessActivity = auditRows.map((item) => ({
    id: item.id,
    at: item.created_at,
    action: item.action,
    summary: summarizePlatformAudit({
      action: item.action,
      entityType: item.entity_type,
      metadata: (item.metadata ?? {}) as Record<string, unknown>,
      before: (item.before_json ?? null) as Record<string, unknown> | null,
      after: (item.after_json ?? null) as Record<string, unknown> | null,
      targetName: row.full_name,
    }),
  }));

  return { ...row, modules, recentAccessActivity };
}

export async function revokeModuleAccess(input: {
  userId: string;
  module: OsModule;
  reason?: string | null;
}) {
  const session = await requireGlobalSuperAdmin();
  const target = await assertSameInstitution(session.user.institution_id, input.userId);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.from("user_module_access").upsert(
    {
      institution_id: target.institution_id,
      user_id: input.userId,
      module: input.module,
      status: "INACTIVE",
      granted_by: session.user.id,
    },
    { onConflict: "user_id,module" },
  );
  if (error) {
    logger.error("Module access revoke failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId: target.institution_id,
    actorUserId: session.user.id,
    actorRole: "GLOBAL_SUPER_ADMIN",
    action: "MODULE_ACCESS_REVOKED",
    entityType: "user_module_access",
    entityId: input.userId,
    reason: input.reason ?? null,
    metadata: { module: input.module },
  });
}

export async function grantModuleAccessForUser(input: {
  userId: string;
  module: OsModule;
  reason?: string | null;
}) {
  const session = await requireGlobalSuperAdmin();
  const target = await assertSameInstitution(session.user.institution_id, input.userId);
  await grantModuleAccess({
    institutionId: target.institution_id,
    userId: input.userId,
    module: input.module,
    grantedBy: session.user.id,
  });
  await writeAuditLog({
    institutionId: target.institution_id,
    actorUserId: session.user.id,
    actorRole: "GLOBAL_SUPER_ADMIN",
    action: "MODULE_ACCESS_GRANTED",
    entityType: "user_module_access",
    entityId: input.userId,
    reason: input.reason ?? null,
    metadata: { module: input.module },
  });
}

export async function listModuleAdmins(module?: OsModule): Promise<ModuleAdminRow[]> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("user_module_roles")
    .select(
      "user_id, status, created_at, users!user_module_roles_user_id_fkey!inner(full_name, email, status, institution_id), modules!inner(code, status), roles!inner(code)",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE");
  if (error) {
    logger.error("Failed to list module admins", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const rows: ModuleAdminRow[] = [];
  for (const row of data ?? []) {
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (!user || !moduleRow || !role || !isOsModule(moduleRow.code)) continue;
    if (moduleRow.status !== "ACTIVE") continue;
    if (role.code !== "MODULE_ADMIN") continue;
    if (module && moduleRow.code !== module) continue;
    rows.push({
      user_id: row.user_id,
      full_name: user.full_name,
      email: user.email,
      status: user.status,
      module: moduleRow.code,
      role: role.code,
      campus_id: null,
      campus_ids: [],
      campus_name: null,
      assigned_on: typeof row.created_at === "string" ? row.created_at : null,
    });
  }

  const adminIds = rows.map((row) => row.user_id);
  if (adminIds.length > 0) {
    const { data: campusRows, error: campusError } = await supabase
      .from("user_campus_access")
      .select("user_id, effective_from, effective_to, campuses!inner(id, code, name, display_order)")
      .eq("institution_id", session.user.institution_id)
      .eq("status", "ACTIVE")
      .in("user_id", adminIds);
    if (!campusError) {
      const nowMs = Date.now();
      const campusesByUser = new Map<
        string,
        Array<{ id: string; code: string; name: string; displayOrder: number }>
      >();
      for (const campusRow of campusRows ?? []) {
        if (
          !isCampusMembershipCurrentlyEffective(
            campusRow as { effective_from?: string | null; effective_to?: string | null },
            nowMs,
          )
        ) {
          continue;
        }
        const campus = Array.isArray(campusRow.campuses) ? campusRow.campuses[0] : campusRow.campuses;
        if (!campus?.id) continue;
        const list = campusesByUser.get(campusRow.user_id) ?? [];
        if (!list.some((existing) => existing.id === (campus.id as string))) {
          list.push({
            id: campus.id as string,
            code: String((campus as { code?: string }).code ?? ""),
            name: String((campus as { name?: string }).name ?? ""),
            displayOrder: Number((campus as { display_order?: number | null }).display_order ?? 0),
          });
        }
        campusesByUser.set(campusRow.user_id, list);
      }
      for (const row of rows) {
        const campuses = campusesByUser.get(row.user_id) ?? [];
        campuses.sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
        row.campus_ids = campuses.map((campus) => campus.id);
        row.campus_id = campuses[0]?.id ?? null;
        row.campus_name =
          campuses.length === 0
            ? null
            : formatAssignedCampusNames(campuses) === "Not assigned"
              ? null
              : formatAssignedCampusNames(campuses);
      }
    }
  }

  return rows.sort((a, b) => a.full_name.localeCompare(b.full_name) || a.module.localeCompare(b.module));
}

export async function assignModuleAdmin(input: {
  userId: string;
  module: OsModule;
  campusId: string;
  reason?: string | null;
}) {
  const session = await requireGlobalSuperAdmin();
  await assertSameInstitution(session.user.institution_id, input.userId);
  if (!input.campusId) {
    throw new AppError("VALIDATION_ERROR", "Campus is required for a module admin.");
  }
  if (input.userId === session.user.id) {
    throw new AppError("VALIDATION_ERROR", "You cannot assign yourself as a module admin.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("assign_module_admin", {
    p_user_id: input.userId,
    p_module: input.module,
    p_campus_id: input.campusId,
    p_reason: input.reason ?? null,
  });
  if (error) {
    logger.error("assign_module_admin failed", { code: error.code, message: error.message });
    if (error.message?.includes("FORBIDDEN_SELF_ASSIGN")) {
      throw new AppError("VALIDATION_ERROR", "You cannot assign yourself as a module admin.");
    }
    if (error.message?.includes("CAMPUS_REQUIRED")) {
      throw new AppError("VALIDATION_ERROR", "Campus is required for a module admin.");
    }
    if (error.message?.includes("CAMPUS_INACTIVE")) {
      throw new AppError("VALIDATION_ERROR", "Choose an active campus.");
    }
    if (error.message?.includes("CAMPUS_NOT_FOUND") || error.message?.includes("CAMPUS_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "That campus is not available in your institution.");
    }
    if (error.message?.includes("GSA_CAMPUS_NOT_STORED")) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Global Super Admin access covers every campus and is not stored as a campus assignment.",
      );
    }
    if (error.message?.includes("USER_NOT_FOUND")) {
      throw new AppError("NOT_FOUND", "User not found.");
    }
    if (error.message?.includes("MODULE_NOT_FOUND")) {
      throw new AppError("VALIDATION_ERROR", "Unknown module.");
    }
    throw new AppError("INTERNAL_ERROR");
  }
}

/** Single-campus reassignment (Admissions/Placements) or add for Academics. */
export async function reassignUserCampus(input: {
  userId: string;
  campusId: string;
  module?: OsModule;
}) {
  const targetModule = input.module ?? "ACADEMICS";
  await syncUserCampusMemberships({
    userId: input.userId,
    campusIds: [input.campusId],
    mode: targetModule === "ACADEMICS" || targetModule === "PLACEMENTS" ? "add" : "replace",
    module: targetModule,
  });
}

/**
 * Sync ACTIVE campus memberships for a user.
 * Academics: multi-membership allowed (add/replace set).
 * Admissions/Placements: exactly one campus (replace semantics).
 */
export async function syncUserCampusMemberships(input: {
  userId: string;
  campusIds: readonly string[];
  mode?: "add" | "replace";
  module?: OsModule;
}) {
  const session = await requireGlobalSuperAdmin();
  await assertSameInstitution(session.user.institution_id, input.userId);
  const desired = [...new Set(input.campusIds.filter(Boolean))];
  if (desired.length === 0) {
    throw new AppError("VALIDATION_ERROR", "At least one campus is required.");
  }
  const supabase = await createAuthenticatedServerClient();

  const [roleRes, accessRes, moduleRoleRes, admissionsRes, facultyRes] = await Promise.all([
    supabase
      .from("user_roles")
      .select("status, roles!inner(code)")
      .eq("user_id", input.userId)
      .eq("status", "ACTIVE"),
    supabase
      .from("user_module_access")
      .select("module, status")
      .eq("institution_id", session.user.institution_id)
      .eq("user_id", input.userId)
      .eq("status", "ACTIVE"),
    supabase
      .from("user_module_roles")
      .select("status, modules!inner(code, status), roles!inner(code)")
      .eq("institution_id", session.user.institution_id)
      .eq("user_id", input.userId)
      .eq("status", "ACTIVE"),
    supabase
      .from("admissions_staff_memberships")
      .select("role_code, status")
      .eq("institution_id", session.user.institution_id)
      .eq("user_id", input.userId)
      .eq("status", "ACTIVE"),
    supabase
      .from("faculty_profiles")
      .select("id")
      .eq("institution_id", session.user.institution_id)
      .eq("user_id", input.userId)
      .eq("status", "ACTIVE")
      .limit(1),
  ]);
  if (
    roleRes.error ||
    accessRes.error ||
    moduleRoleRes.error ||
    admissionsRes.error ||
    facultyRes.error
  ) {
    logger.error("Failed to resolve target user eligibility for campus update", {
      roles: roleRes.error?.code,
      access: accessRes.error?.code,
      moduleRoles: moduleRoleRes.error?.code,
      admissions: admissionsRes.error?.code,
      faculty: facultyRes.error?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const platformRoles = asRoleCodes(
    (roleRes.data ?? []) as Array<{
      status: string;
      roles: { code: string } | { code: string }[] | null;
    }>,
  );
  const moduleAccess = (accessRes.data ?? [])
    .map((row) => String(row.module ?? ""))
    .filter((code): code is OsModule => isOsModule(code));
  const moduleRoles: Array<{ module: OsModule; role: string }> = [];
  for (const row of moduleRoleRes.data ?? []) {
    const mod = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (!mod || mod.status !== "ACTIVE" || !role?.code || !isOsModule(mod.code)) continue;
    moduleRoles.push({ module: mod.code, role: role.code });
  }
  const admissionsRoles = (admissionsRes.data ?? [])
    .map((row) => (typeof row.role_code === "string" ? row.role_code : ""))
    .filter(Boolean);

  const policy = resolveUserCampusEditPolicy({
    platform_roles: platformRoles,
    module_access: moduleAccess,
    module_roles: moduleRoles,
    admissions_roles: admissionsRoles,
    hasActiveFacultyProfile: (facultyRes.data ?? []).length > 0,
  });
  if (!policy.editable) {
    throw new AppError("VALIDATION_ERROR", policy.reason);
  }
  if (policy.mode === "single" && desired.length !== 1) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Admissions and mixed-module staff may have only one campus.",
    );
  }
  const mode = policy.mode === "multi" ? (input.mode ?? "replace") : "replace";

  const { data: existingRows, error: existingError } = await supabase
    .from("user_campus_access")
    .select("campus_id, effective_from, effective_to")
    .eq("user_id", input.userId)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE");
  if (existingError) {
    logger.error("Failed to load campus memberships", { code: existingError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const nowMs = Date.now();
  const existing = new Set(
    (existingRows ?? [])
      .filter((row) =>
        isCampusMembershipCurrentlyEffective(
          row as { effective_from?: string | null; effective_to?: string | null },
          nowMs,
        ),
      )
      .map((row) => row.campus_id as string)
      .filter(Boolean),
  );

  for (const campusId of desired) {
    if (existing.has(campusId)) continue;
    const { error } = await supabase.rpc("grant_user_campus_access", {
      p_user_id: input.userId,
      p_campus_id: campusId,
      p_reason: "Super Admin campus membership",
    });
    if (error) {
      logger.error("grant_user_campus_access failed", { code: error.code });
      if (error.message?.includes("GSA_CAMPUS_NOT_STORED")) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Global Super Admin access covers every campus and is not stored as a campus assignment.",
        );
      }
      if (error.message?.includes("CAMPUS_INACTIVE")) {
        throw new AppError("VALIDATION_ERROR", "Choose an active campus.");
      }
      if (error.message?.includes("CAMPUS_MISMATCH")) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Multi-campus access is only allowed for Academics-only or Placements-only staff.",
        );
      }
      if (error.message?.includes("CAMPUS_MODULE_FORBIDDEN")) {
        throw new AppError("FORBIDDEN", "Campus access cannot be updated for this user.");
      }
      if (error.message?.includes("CAMPUS_NOT_FOUND") || error.message?.includes("FORBIDDEN")) {
        throw new AppError("FORBIDDEN", "That campus is not available in your institution.");
      }
      throw new AppError("VALIDATION_ERROR", "Campus access could not be changed.");
    }
  }

  if (mode === "replace") {
    for (const campusId of existing) {
      if (desired.includes(campusId)) continue;
      const { error } = await supabase.rpc("revoke_user_campus_access", {
        p_user_id: input.userId,
        p_campus_id: campusId,
        p_reason: "Super Admin campus membership revocation",
      });
      if (error) {
        logger.error("revoke_user_campus_access failed", { code: error.code });
        if (error.message?.includes("CAMPUS_LAST_MEMBERSHIP")) {
          throw new AppError(
            "VALIDATION_ERROR",
            "At least one campus membership must remain active.",
          );
        }
        throw new AppError("VALIDATION_ERROR", "Campus access could not be changed.");
      }
    }
  }
}

export async function revokeModuleAdmin(input: {
  userId: string;
  module: OsModule;
  reason?: string | null;
}) {
  const session = await requireGlobalSuperAdmin();
  await assertSameInstitution(session.user.institution_id, input.userId);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("revoke_module_admin", {
    p_user_id: input.userId,
    p_module: input.module,
    p_reason: input.reason ?? null,
  });
  if (error) {
    logger.error("revoke_module_admin failed", { code: error.code, message: error.message });
    throw new AppError("INTERNAL_ERROR");
  }
}

export async function setPlatformUserStatus(input: {
  userId: string;
  status: "ACTIVE" | "INACTIVE";
  reason?: string | null;
}) {
  const session = await requireGlobalSuperAdmin();
  const target = await assertSameInstitution(session.user.institution_id, input.userId);

  if (input.status === "INACTIVE") {
    const isGsa = await userIsActiveGlobalSuperAdmin(input.userId);
    if (isGsa) {
      const activeCount = await countActiveGlobalSuperAdmins(session.user.institution_id);
      if (activeCount <= 1) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Cannot deactivate the final active Global Super Admin account.",
        );
      }
    }
  }

  await syncAppUserStatus({
    userId: input.userId,
    institutionId: target.institution_id,
    status: input.status,
  });

  await writeAuditLog({
    institutionId: target.institution_id,
    actorUserId: session.user.id,
    actorRole: "GLOBAL_SUPER_ADMIN" as RoleCode,
    action: "USER_STATUS_CHANGED",
    entityType: "USER",
    entityId: input.userId,
    before: { status: target.status },
    after: { status: input.status },
    reason: input.reason ?? null,
  });
}
