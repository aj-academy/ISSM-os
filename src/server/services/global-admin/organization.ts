import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { isOsModule, type OsModule } from "@/lib/modules/catalog";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listCampusRelatedAudit } from "@/server/services/global-admin/audit";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export type OrganizationCampusSummary = {
  id: string;
  code: string;
  name: string;
  status: "ACTIVE" | "INACTIVE" | string;
  displayOrder: number;
  /** Campuses have no own timezone column — institution timezone is shown. */
  timeZone: string | null;
  staffCount: number;
  studentCount: number;
  facultyCount: number;
  moduleAdminCount: number;
};

export type OrganizationCampusModuleAdmin = {
  userId: string;
  fullName: string;
  email: string;
  module: OsModule;
};

export type OrganizationCampusDetail = OrganizationCampusSummary & {
  batchCount: number;
  sectionCount: number;
  houseCount: number;
  moduleAdmins: OrganizationCampusModuleAdmin[];
  recentAudit: Awaited<ReturnType<typeof listCampusRelatedAudit>>;
};

export type OrganizationOverview = {
  purpose: string;
  campusVsUniversity: {
    campus: string;
    awardingUniversity: string;
  };
  timeZone: string | null;
  campuses: OrganizationCampusSummary[];
};

async function headCount(
  run: () => PromiseLike<{ count: number | null; error: { code?: string } | null }>,
  label: string,
): Promise<number> {
  const { count, error } = await run();
  if (error) {
    logger.error("Organization count failed", { label, code: error.code });
    throw new AppError("INTERNAL_ERROR", "Organization data could not be loaded.");
  }
  return count ?? 0;
}

async function campusCounts(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  campusId: string,
) {
  const [staffCount, studentCount, facultyAccessRows, moduleAdminRows] = await Promise.all([
    headCount(
      () =>
        supabase
          .from("user_campus_access")
          .select("user_id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .eq("campus_id", campusId)
          .eq("status", "ACTIVE"),
      "staff",
    ),
    headCount(
      () =>
        supabase
          .from("student_profiles")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .eq("current_campus_id", campusId),
      "students",
    ),
    supabase
      .from("user_campus_access")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("campus_id", campusId)
      .eq("status", "ACTIVE"),
    supabase
      .from("user_module_roles")
      .select("user_id, modules!inner(code, status), roles!inner(code)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE"),
  ]);

  const campusUserIds = new Set(
    (facultyAccessRows.data ?? [])
      .map((row) => row.user_id)
      .filter((id): id is string => typeof id === "string"),
  );

  let facultyCount = 0;
  if (campusUserIds.size > 0) {
    facultyCount = await headCount(
      () =>
        supabase
          .from("faculty_profiles")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .in("user_id", [...campusUserIds]),
      "faculty",
    );
  }

  const moduleAdminUserIds = new Set<string>();
  for (const row of moduleAdminRows.data ?? []) {
    const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    if (!moduleRow || !role) continue;
    if (moduleRow.status !== "ACTIVE") continue;
    if (role.code !== "MODULE_ADMIN") continue;
    if (!isOsModule(moduleRow.code)) continue;
    if (!campusUserIds.has(row.user_id)) continue;
    moduleAdminUserIds.add(row.user_id);
  }

  return {
    staffCount,
    studentCount,
    facultyCount,
    moduleAdminCount: moduleAdminUserIds.size,
  };
}

export async function getOrganizationOverview(): Promise<OrganizationOverview> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const timeZone = await getInstitutionTimezone(institutionId);

  const { data, error } = await supabase
    .from("campuses")
    .select("id, code, name, status, display_order")
    .eq("institution_id", institutionId)
    .order("display_order", { ascending: true });

  if (error) {
    logger.error("Failed to list organization campuses", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Organization data could not be loaded.");
  }

  const campuses: OrganizationCampusSummary[] = [];
  for (const row of data ?? []) {
    const counts = await campusCounts(supabase, institutionId, row.id);
    campuses.push({
      id: row.id,
      code: row.code,
      name: row.name,
      status: row.status,
      displayOrder: Number(row.display_order ?? 0),
      timeZone,
      ...counts,
    });
  }

  return {
    purpose:
      "Organization defines the operational structure of ISSM OS. Campuses determine where staff, students and campus-owned activity belong.",
    campusVsUniversity: {
      campus: "Campus = operational/security boundary",
      awardingUniversity: "Awarding University = academic affiliation/award context",
    },
    timeZone,
    campuses,
  };
}

export async function getOrganizationCampusDetail(
  campusId: string,
): Promise<OrganizationCampusDetail> {
  const session = await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const timeZone = await getInstitutionTimezone(institutionId);

  const { data: campus, error } = await supabase
    .from("campuses")
    .select("id, code, name, status, display_order")
    .eq("institution_id", institutionId)
    .eq("id", campusId)
    .maybeSingle();

  if (error) {
    logger.error("Failed to load campus detail", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Campus could not be loaded.");
  }
  if (!campus) throw new AppError("NOT_FOUND", "Campus not found.");

  const counts = await campusCounts(supabase, institutionId, campusId);

  const [batchCount, sectionCount, houseCount, accessRows, moduleRoleRows] = await Promise.all([
    headCount(
      () =>
        supabase
          .from("batches")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .eq("campus_id", campusId),
      "batches",
    ),
    headCount(
      () =>
        supabase
          .from("sections")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .eq("campus_id", campusId),
      "sections",
    ),
    headCount(
      () =>
        supabase
          .from("academic_houses")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .eq("campus_id", campusId),
      "houses",
    ),
    supabase
      .from("user_campus_access")
      .select("user_id")
      .eq("institution_id", institutionId)
      .eq("campus_id", campusId)
      .eq("status", "ACTIVE"),
    supabase
      .from("user_module_roles")
      .select(
        "user_id, modules!inner(code, status), roles!inner(code), users!user_module_roles_user_id_fkey!inner(full_name, email, status)",
      )
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE"),
  ]);

  const campusUserIds = new Set(
    (accessRows.data ?? [])
      .map((row) => row.user_id)
      .filter((id): id is string => typeof id === "string"),
  );

  const moduleAdmins: OrganizationCampusModuleAdmin[] = [];
  for (const row of moduleRoleRows.data ?? []) {
    if (!campusUserIds.has(row.user_id)) continue;
    const moduleRow = Array.isArray(row.modules) ? row.modules[0] : row.modules;
    const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    if (!moduleRow || !role || !user) continue;
    if (moduleRow.status !== "ACTIVE" || role.code !== "MODULE_ADMIN") continue;
    if (!isOsModule(moduleRow.code)) continue;
    moduleAdmins.push({
      userId: row.user_id,
      fullName: user.full_name,
      email: user.email,
      module: moduleRow.code,
    });
  }
  moduleAdmins.sort(
    (a, b) => a.fullName.localeCompare(b.fullName) || a.module.localeCompare(b.module),
  );

  const recentAudit = await listCampusRelatedAudit(campusId, 8);

  return {
    id: campus.id,
    code: campus.code,
    name: campus.name,
    status: campus.status,
    displayOrder: Number(campus.display_order ?? 0),
    timeZone,
    ...counts,
    batchCount,
    sectionCount,
    houseCount,
    moduleAdmins,
    recentAudit,
  };
}
