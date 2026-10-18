/**
 * Super Admin Users directory categories.
 *
 * FINANCE_OFFICER catalogue gap (Phase A):
 * - DB: admissions_staff_memberships.role_code allows FINANCE_OFFICER
 * - TS: ADMISSIONS_STAFF_ROLES does not include FINANCE_OFFICER
 * - UI: Admissions category includes these memberships; display the exact stored code
 * - Authorization is unchanged — category membership is display/filter only
 */

export const USER_DIRECTORY_CATEGORIES = [
  "all",
  "gsa",
  "module-admins",
  "admissions",
  "academics",
  "placement",
  "faculty",
  "students",
  "other",
] as const;

export type UserDirectoryCategory = (typeof USER_DIRECTORY_CATEGORIES)[number];

/** Alias kept for old Module Access bookmarks. */
export const USER_DIRECTORY_CATEGORY_ALIASES: Record<string, UserDirectoryCategory> = {
  "module-access": "all",
  "module-admin": "module-admins",
  "module_admins": "module-admins",
  "global-super-admin": "gsa",
  "other-staff": "other",
  student: "students",
};

export const USER_DIRECTORY_CATEGORY_LABELS: Record<UserDirectoryCategory, string> = {
  all: "All",
  gsa: "Global Super Admin",
  "module-admins": "Module Admins",
  admissions: "Admissions",
  academics: "Academics",
  placement: "Placement",
  faculty: "Faculty",
  students: "Students",
  other: "Other Staff",
};

export function parseUserDirectoryCategory(
  value: string | null | undefined,
): UserDirectoryCategory {
  const raw = (value ?? "all").trim().toLowerCase();
  if ((USER_DIRECTORY_CATEGORIES as readonly string[]).includes(raw)) {
    return raw as UserDirectoryCategory;
  }
  return USER_DIRECTORY_CATEGORY_ALIASES[raw] ?? "all";
}

export type UserCategoryMembershipInput = {
  platform_roles: string[];
  module_access: string[];
  module_roles: Array<{ module: string; role: string }>;
  admissions_roles: string[];
};

/** Deterministic category membership for a single identity (no duplication of the user). */
export function userBelongsToCategory(
  row: UserCategoryMembershipInput,
  category: UserDirectoryCategory,
): boolean {
  if (category === "all") return true;

  const platform = new Set(row.platform_roles);
  const modules = new Set(row.module_access);
  const moduleRoles = row.module_roles;
  const admissions = row.admissions_roles;

  const isGsa = platform.has("GLOBAL_SUPER_ADMIN") || platform.has("SUPER_ADMIN");
  const isModuleAdmin = moduleRoles.some((item) => item.role === "MODULE_ADMIN");
  const isFaculty =
    platform.has("FACULTY") ||
    platform.has("FACULTY_COORDINATOR") ||
    moduleRoles.some(
      (item) => item.role === "FACULTY" || item.role === "FACULTY_COORDINATOR",
    );
  const isStudent =
    platform.has("STUDENT") || moduleRoles.some((item) => item.role === "STUDENT");
  const isPlacement =
    platform.has("PLACEMENT_COORDINATOR") ||
    modules.has("PLACEMENTS") ||
    moduleRoles.some(
      (item) =>
        item.module === "PLACEMENTS" || item.role === "PLACEMENT_COORDINATOR",
    );
  const isAdmissions = admissions.length > 0 || modules.has("ADMISSIONS");
  const isAcademics =
    modules.has("ACADEMICS") ||
    moduleRoles.some((item) => item.module === "ACADEMICS");

  switch (category) {
    case "gsa":
      return isGsa;
    case "module-admins":
      return isModuleAdmin;
    case "admissions":
      return isAdmissions;
    case "academics":
      return isAcademics;
    case "placement":
      return isPlacement;
    case "faculty":
      return isFaculty;
    case "students":
      return isStudent;
    case "other":
      return !(
        isGsa ||
        isModuleAdmin ||
        isAdmissions ||
        isAcademics ||
        isPlacement ||
        isFaculty ||
        isStudent
      );
    default:
      return true;
  }
}

/** Concise role line for table cells — unknown codes (e.g. FINANCE_OFFICER) stay exact. */
export function conciseRoleSummary(row: UserCategoryMembershipInput): string[] {
  const badges: string[] = [];
  for (const code of row.platform_roles) {
    if (code === "SUPER_ADMIN") {
      if (!badges.includes("GLOBAL_SUPER_ADMIN") && !badges.includes("SUPER_ADMIN")) {
        badges.push("SUPER_ADMIN");
      }
      continue;
    }
    if (!badges.includes(code)) badges.push(code);
  }
  for (const item of row.module_roles) {
    const key = `${item.module}:${item.role}`;
    if (!badges.includes(key)) badges.push(item.role === "MODULE_ADMIN" ? `MODULE_ADMIN:${item.module}` : item.role);
  }
  for (const code of row.admissions_roles) {
    if (!badges.includes(code)) badges.push(code);
  }
  return badges.slice(0, 4);
}
