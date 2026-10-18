import { MODULE_DESCRIPTION, MODULE_LABEL, type OsModule } from "@/lib/modules/catalog";
import {
  ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES,
  ADMISSIONS_STAFF_ROLE_LABELS,
  ADMISSIONS_STAFF_ROLES,
  type AdmissionsStaffRole,
} from "@/types/admissions";
import { moduleRoleLabel, platformRoleLabel } from "@/lib/super-admin/role-labels";
import type { AuthSourceKind, PermissionScopeValue } from "@/lib/super-admin/effective-permissions";
import { MATRIX_ROLE_COLUMNS } from "@/lib/super-admin/effective-permissions";

export type GovernanceRoleKind = "PLATFORM" | "MODULE" | "ADMISSIONS";

export type GovernanceRoleGroup =
  | "Platform"
  | "Admissions"
  | "Academics"
  | "Placement"
  | "Faculty / Teaching"
  | "Student"
  | "Other";

export type GovernanceRoleDefinition = {
  code: string;
  label: string;
  kind: GovernanceRoleKind;
  group: GovernanceRoleGroup;
  /** Access breadth of the role definition (not a specific holder). */
  accessScope: PermissionScopeValue;
  scopeLabel: string;
  moduleLabel: string | null;
  moduleCode: OsModule | null;
  purpose: string;
  authSource: AuthSourceKind;
  /** Extra catalogue note (e.g. FINANCE_OFFICER TypeScript gap). */
  catalogueNote?: string;
  deprecated?: boolean;
  /** Role exists in stored data but is absent from TypeScript admissions catalogue. */
  storedOnly?: boolean;
};

/** Business descriptions for platform/module role codes. */
const ROLE_PURPOSE: Record<string, string> = {
  GLOBAL_SUPER_ADMIN:
    "Platform-wide authority for users, module access, module admins, data oversight, and governance. No fixed campus grant is required; the operational campus selector only affects campus-sensitive views.",
  SUPER_ADMIN: "Deprecated legacy platform admin. Prefer Global Super Admin.",
  MODULE_ADMIN:
    "Manages one product module for a single assigned campus. Role definition is institution-wide; each holder is campus-bound.",
  FACULTY_COORDINATOR:
    "Coordinates academic delivery for assigned programmes and sections — not full campus academic administration.",
  FACULTY:
    "Teaching staff with classroom, attendance, assessment, and marks responsibilities limited to faculty assignments.",
  STUDENT:
    "Learner portal access to own academic and placement records. Campus comes from the student profile current campus, not staff campus grants.",
  PLACEMENT_COORDINATOR:
    "Runs day-to-day placement operations within the Placements module for the assigned campus context.",
};

export const PLATFORM_MATRIX_ROLE_CODES = MATRIX_ROLE_COLUMNS.map((row) => row.code);

export function matrixRoleLabel(code: string): string {
  return MATRIX_ROLE_COLUMNS.find((row) => row.code === code)?.label ?? moduleRoleLabel(code);
}

export function permissionBusinessLabel(key: string): string {
  const leaf = key.split(".").pop() ?? key;
  return leaf
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function permissionAreaFromKey(
  key: string,
): "Platform" | "Academics" | "Admissions" | "Placements" {
  if (key.startsWith("global.") || key.startsWith("platform.")) return "Platform";
  if (key.startsWith("academics.")) return "Academics";
  if (key.startsWith("admissions.")) return "Admissions";
  if (key.startsWith("placements.")) return "Placements";
  return "Platform";
}

function accessScopeLabel(scope: PermissionScopeValue): string {
  if (scope === "FULL") return "Institution-wide";
  if (scope === "CAMPUS") return "Campus-scoped holders";
  if (scope === "ASSIGNED") return "Assignment-scoped";
  if (scope === "SELF") return "Self only";
  if (scope === "VIEW_ONLY") return "View only";
  return "None";
}

export function buildStaticRoleCatalogue(): GovernanceRoleDefinition[] {
  const platform: GovernanceRoleDefinition[] = [
    {
      code: "GLOBAL_SUPER_ADMIN",
      label: platformRoleLabel("GLOBAL_SUPER_ADMIN"),
      kind: "PLATFORM",
      group: "Platform",
      accessScope: "FULL",
      scopeLabel: accessScopeLabel("FULL"),
      moduleLabel: null,
      moduleCode: null,
      purpose: ROLE_PURPOSE.GLOBAL_SUPER_ADMIN,
      authSource: "SERVER_GUARD",
    },
    {
      code: "SUPER_ADMIN",
      label: platformRoleLabel("SUPER_ADMIN"),
      kind: "PLATFORM",
      group: "Platform",
      accessScope: "FULL",
      scopeLabel: accessScopeLabel("FULL"),
      moduleLabel: null,
      moduleCode: null,
      purpose: ROLE_PURPOSE.SUPER_ADMIN,
      authSource: "DATABASE_ROLE",
      deprecated: true,
    },
  ];

  const moduleRoles: GovernanceRoleDefinition[] = [
    {
      code: "MODULE_ADMIN",
      label: moduleRoleLabel("MODULE_ADMIN"),
      kind: "MODULE",
      group: "Platform",
      accessScope: "CAMPUS",
      scopeLabel: accessScopeLabel("CAMPUS"),
      moduleLabel: "Any module",
      moduleCode: null,
      purpose: ROLE_PURPOSE.MODULE_ADMIN,
      authSource: "MODULE_MEMBERSHIP",
    },
    {
      code: "FACULTY_COORDINATOR",
      label: moduleRoleLabel("FACULTY_COORDINATOR"),
      kind: "MODULE",
      group: "Faculty / Teaching",
      accessScope: "ASSIGNED",
      scopeLabel: accessScopeLabel("ASSIGNED"),
      moduleLabel: MODULE_LABEL.ACADEMICS,
      moduleCode: "ACADEMICS",
      purpose: ROLE_PURPOSE.FACULTY_COORDINATOR,
      authSource: "ASSIGNMENT_SCOPE",
    },
    {
      code: "FACULTY",
      label: moduleRoleLabel("FACULTY"),
      kind: "MODULE",
      group: "Faculty / Teaching",
      accessScope: "ASSIGNED",
      scopeLabel: accessScopeLabel("ASSIGNED"),
      moduleLabel: MODULE_LABEL.ACADEMICS,
      moduleCode: "ACADEMICS",
      purpose: ROLE_PURPOSE.FACULTY,
      authSource: "ASSIGNMENT_SCOPE",
    },
    {
      code: "STUDENT",
      label: moduleRoleLabel("STUDENT"),
      kind: "MODULE",
      group: "Student",
      accessScope: "SELF",
      scopeLabel: accessScopeLabel("SELF"),
      moduleLabel: MODULE_LABEL.ACADEMICS,
      moduleCode: "ACADEMICS",
      purpose: ROLE_PURPOSE.STUDENT,
      authSource: "SELF_ONLY",
    },
    {
      code: "PLACEMENT_COORDINATOR",
      label: moduleRoleLabel("PLACEMENT_COORDINATOR"),
      kind: "MODULE",
      group: "Placement",
      accessScope: "CAMPUS",
      scopeLabel: accessScopeLabel("CAMPUS"),
      moduleLabel: MODULE_LABEL.PLACEMENTS,
      moduleCode: "PLACEMENTS",
      purpose: ROLE_PURPOSE.PLACEMENT_COORDINATOR,
      authSource: "MODULE_MEMBERSHIP",
    },
  ];

  const admissions: GovernanceRoleDefinition[] = ADMISSIONS_STAFF_ROLES.map((code) => ({
    code,
    label: ADMISSIONS_STAFF_ROLE_LABELS[code],
    kind: "ADMISSIONS" as const,
    group: "Admissions" as const,
    accessScope: "CAMPUS" as const,
    scopeLabel: accessScopeLabel("CAMPUS"),
    moduleLabel: MODULE_LABEL.ADMISSIONS,
    moduleCode: "ADMISSIONS" as const,
    purpose: ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES[code as AdmissionsStaffRole],
    authSource: "MODULE_MEMBERSHIP" as const,
  }));

  // Academics Module Admin is the same MODULE_ADMIN code with Academics module —
  // represented once as MODULE_ADMIN. Grouping UI still surfaces Academics context.

  return [...platform, ...moduleRoles, ...admissions];
}

/** Catalogue entry for DB-only admissions codes such as FINANCE_OFFICER. */
export function buildStoredOnlyAdmissionsRole(code: string): GovernanceRoleDefinition {
  return {
    code,
    label: code,
    kind: "ADMISSIONS",
    group: "Admissions",
    accessScope: "CAMPUS",
    scopeLabel: accessScopeLabel("CAMPUS"),
    moduleLabel: MODULE_LABEL.ADMISSIONS,
    moduleCode: "ADMISSIONS",
    purpose: "Stored admissions membership role found in data.",
    authSource: "MODULE_MEMBERSHIP",
    storedOnly: true,
    catalogueNote:
      "Stored role — not represented in the current TypeScript admissions role catalogue.",
  };
}

export function moduleCatalogueCopy(module: OsModule) {
  const purposes: Record<OsModule, string> = {
    ADMISSIONS:
      "Manages enquiries, applications, confirmations and admission operations.",
    ACADEMICS:
      "Manages enrolled students, faculty, sections, attendance, assessments and academic delivery.",
    PLACEMENTS:
      "Manages placement registrations, employers, drives and offers.",
  };
  return {
    code: module,
    name: MODULE_LABEL[module],
    description: purposes[module] || MODULE_DESCRIPTION[module],
  };
}

export const ROLE_GROUP_ORDER: GovernanceRoleGroup[] = [
  "Platform",
  "Admissions",
  "Academics",
  "Placement",
  "Faculty / Teaching",
  "Student",
  "Other",
];

/** Roles that operate inside each product module (not only GSA onboarding). */
export const MODULE_SUPPORTED_ROLES: Record<OsModule, readonly string[]> = {
  ACADEMICS: ["MODULE_ADMIN", "FACULTY_COORDINATOR", "FACULTY", "STUDENT"],
  ADMISSIONS: ["MODULE_ADMIN", ...ADMISSIONS_STAFF_ROLES],
  PLACEMENTS: ["MODULE_ADMIN", "PLACEMENT_COORDINATOR"],
};
