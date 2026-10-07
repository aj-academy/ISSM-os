import { MODULE_DESCRIPTION, MODULE_LABEL, type OsModule } from "@/lib/modules/catalog";
import {
  ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES,
  ADMISSIONS_STAFF_ROLE_LABELS,
  ADMISSIONS_STAFF_ROLES,
  type AdmissionsStaffRole,
} from "@/types/admissions";
import { moduleRoleLabel, platformRoleLabel } from "@/lib/super-admin/role-labels";

export type GovernanceRoleKind = "PLATFORM" | "MODULE" | "ADMISSIONS";

export type GovernanceRoleDefinition = {
  code: string;
  label: string;
  kind: GovernanceRoleKind;
  scopeLabel: string;
  moduleLabel: string | null;
  purpose: string;
  deprecated?: boolean;
};

/** Business descriptions for platform/module role codes. */
const ROLE_PURPOSE: Record<string, string> = {
  GLOBAL_SUPER_ADMIN:
    "Institution-wide platform oversight: users, module access, module admins, and governance audit.",
  SUPER_ADMIN: "Deprecated legacy platform admin. Prefer Global Super Admin.",
  MODULE_ADMIN:
    "Module-level administrator for a specific product module (Academics, Admissions, or Placements).",
  FACULTY_COORDINATOR: "Coordinates academic operations for assigned programmes and sections.",
  FACULTY: "Teaching staff with academic classroom and assessment responsibilities.",
  STUDENT: "Learner account with student portal access.",
  PLACEMENT_COORDINATOR: "Runs day-to-day placement operations within the Placements module.",
};

export const PLATFORM_MATRIX_ROLE_CODES = [
  "GLOBAL_SUPER_ADMIN",
  "MODULE_ADMIN",
  "FACULTY_COORDINATOR",
  "FACULTY",
  "STUDENT",
  "PLACEMENT_COORDINATOR",
] as const;

export function matrixRoleLabel(code: string): string {
  return moduleRoleLabel(code);
}

export function permissionBusinessLabel(key: string): string {
  const leaf = key.split(".").pop() ?? key;
  return leaf
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function permissionAreaFromKey(key: string): "Platform" | "Academics" | "Admissions" | "Placements" {
  if (key.startsWith("global.")) return "Platform";
  if (key.startsWith("academics.")) return "Academics";
  if (key.startsWith("admissions.")) return "Admissions";
  if (key.startsWith("placements.")) return "Placements";
  return "Platform";
}

export function buildStaticRoleCatalogue(): GovernanceRoleDefinition[] {
  const platform: GovernanceRoleDefinition[] = [
    {
      code: "GLOBAL_SUPER_ADMIN",
      label: platformRoleLabel("GLOBAL_SUPER_ADMIN"),
      kind: "PLATFORM",
      scopeLabel: "Platform",
      moduleLabel: null,
      purpose: ROLE_PURPOSE.GLOBAL_SUPER_ADMIN,
    },
    {
      code: "SUPER_ADMIN",
      label: platformRoleLabel("SUPER_ADMIN"),
      kind: "PLATFORM",
      scopeLabel: "Platform",
      moduleLabel: null,
      purpose: ROLE_PURPOSE.SUPER_ADMIN,
      deprecated: true,
    },
  ];

  const moduleRoles: GovernanceRoleDefinition[] = [
    "MODULE_ADMIN",
    "FACULTY_COORDINATOR",
    "FACULTY",
    "STUDENT",
    "PLACEMENT_COORDINATOR",
  ].map((code) => ({
    code,
    label: moduleRoleLabel(code),
    kind: "MODULE" as const,
    scopeLabel: "Module role",
    moduleLabel:
      code === "PLACEMENT_COORDINATOR"
        ? MODULE_LABEL.PLACEMENTS
        : code === "MODULE_ADMIN"
          ? "Any module"
          : MODULE_LABEL.ACADEMICS,
    purpose: ROLE_PURPOSE[code] ?? "Module operational role.",
  }));

  const admissions: GovernanceRoleDefinition[] = ADMISSIONS_STAFF_ROLES.map((code) => ({
    code,
    label: ADMISSIONS_STAFF_ROLE_LABELS[code],
    kind: "ADMISSIONS" as const,
    scopeLabel: "Admissions membership",
    moduleLabel: MODULE_LABEL.ADMISSIONS,
    purpose: ADMISSIONS_STAFF_ROLE_CAPABILITY_NOTES[code as AdmissionsStaffRole],
  }));

  return [...platform, ...moduleRoles, ...admissions];
}

export function moduleCatalogueCopy(module: OsModule) {
  return {
    code: module,
    name: MODULE_LABEL[module],
    description: MODULE_DESCRIPTION[module],
  };
}
