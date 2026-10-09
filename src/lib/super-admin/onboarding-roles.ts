import type { OsModule } from "@/lib/modules/catalog";
import { moduleAccessLabel, moduleRoleLabel } from "@/lib/super-admin/role-labels";

/**
 * Super Admin onboarding assigns Module Admin only.
 * Faculty / Counsellor / Placement Coordinator stay module-owned.
 */
export const ONBOARDING_ROLES_BY_MODULE = {
  ACADEMICS: ["MODULE_ADMIN"] as const,
  ADMISSIONS: ["MODULE_ADMIN"] as const,
  PLACEMENTS: ["MODULE_ADMIN"] as const,
} as const;

export type OnboardingModuleRole = "MODULE_ADMIN";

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
  return "Admissions Admin can now configure Admissions staff and operational roles from Admissions Staff Management.";
}

export function moduleAdminHandoffNote(module: OsModule): string {
  if (module === "ACADEMICS") {
    return "Academics Admin can now configure Faculty Coordinators, Faculty and academic operations from the Academics module. Team members can now be managed inside Academics — Faculty Coordinators via Staff Access, Faculty via Faculty.";
  }
  if (module === "ADMISSIONS") {
    return admissionsRoleOwnershipNote();
  }
  return "Placement Admin can now configure Placement Coordinators and operational assignments from the Placements module. Team members can now be managed inside Placements — Placement Coordinators via Team.";
}

export function moduleAdminOpenHref(module: OsModule): string {
  if (module === "ACADEMICS") return "/academics/admin/scopes";
  if (module === "ADMISSIONS") return "/admissions/team";
  return "/placements/team";
}

export function moduleAdminOpenLabel(module: OsModule): string {
  if (module === "ACADEMICS") return "Open Academics";
  if (module === "ADMISSIONS") return "Open Admissions";
  return "Open Placements";
}

export function describeOnboardingRoleChoice(
  module: OsModule,
  role: string | null | undefined,
): string {
  if (!role) {
    if (module === "ADMISSIONS") return "Configure in Admissions";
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
  for (const osModule of input.modules) {
    if (input.roles[osModule] === "MODULE_ADMIN") {
      steps.push(moduleAdminHandoffNote(osModule));
    } else if (osModule === "ADMISSIONS") {
      steps.push(
        `${moduleAccessLabel("ADMISSIONS")} access granted. ${admissionsRoleOwnershipNote()}`,
      );
    }
  }
  return steps;
}
