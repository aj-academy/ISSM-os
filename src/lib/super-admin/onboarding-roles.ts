import type { OsModule } from "@/lib/modules/catalog";
import { moduleAccessLabel, moduleRoleLabel } from "@/lib/super-admin/role-labels";

/** Roles Super Admin may assign during platform onboarding (canonical only). */
export const ONBOARDING_ROLES_BY_MODULE = {
  ACADEMICS: ["MODULE_ADMIN", "FACULTY_COORDINATOR"] as const,
  /** Staff memberships stay in Admissions; only Module Admin is assignable here. */
  ADMISSIONS: ["MODULE_ADMIN"] as const,
  PLACEMENTS: ["MODULE_ADMIN", "PLACEMENT_COORDINATOR"] as const,
} as const;

export type OnboardingModuleRole =
  | (typeof ONBOARDING_ROLES_BY_MODULE.ACADEMICS)[number]
  | (typeof ONBOARDING_ROLES_BY_MODULE.ADMISSIONS)[number]
  | (typeof ONBOARDING_ROLES_BY_MODULE.PLACEMENTS)[number];

export type ModuleRoleSelection = Partial<Record<OsModule, OnboardingModuleRole | "">>;

export function onboardingRolesForModule(module: OsModule): readonly string[] {
  return ONBOARDING_ROLES_BY_MODULE[module];
}

export function isOnboardingRoleForModule(
  module: OsModule,
  role: string,
): role is OnboardingModuleRole {
  return (ONBOARDING_ROLES_BY_MODULE[module] as readonly string[]).includes(role);
}

export function admissionsRoleOwnershipNote(): string {
  return "Complete Admissions staff role configuration in Admissions Staff Management.";
}

export function describeOnboardingRoleChoice(
  module: OsModule,
  role: string | null | undefined,
): string {
  if (!role) {
    if (module === "ADMISSIONS") {
      return "Configure in Admissions";
    }
    return "Not selected";
  }
  return moduleRoleLabel(role);
}

export function describeModuleAccessState(enabled: boolean): string {
  return enabled ? "Enabled" : "Disabled";
}

export function buildInviteNextSteps(input: {
  modules: OsModule[];
  roles: ModuleRoleSelection;
}): string[] {
  const steps: string[] = [];
  if (input.modules.includes("ADMISSIONS")) {
    steps.push(
      `${moduleAccessLabel("ADMISSIONS")} access granted. ${admissionsRoleOwnershipNote()}`,
    );
  }
  if (input.modules.includes("ACADEMICS") && input.roles.ACADEMICS === "FACULTY_COORDINATOR") {
    steps.push(
      "Academic programme/section mappings remain inside Academics — configure there if needed.",
    );
  }
  if (input.modules.includes("PLACEMENTS") && input.roles.PLACEMENTS === "PLACEMENT_COORDINATOR") {
    steps.push(
      "Company and drive assignments remain inside Placements — configure there if needed.",
    );
  }
  return steps;
}
