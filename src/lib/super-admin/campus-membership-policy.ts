import type { OsModule } from "@/lib/modules/catalog";

export type UserCampusEditPolicy =
  | {
      editable: false;
      mode: "none";
      reason: string;
    }
  | {
      editable: true;
      mode: "multi";
      module: "ACADEMICS" | "PLACEMENTS";
      note: string;
    }
  | {
      editable: true;
      mode: "single";
      module: OsModule;
      note: string;
    };

export function resolveUserCampusEditPolicy(input: {
  platform_roles: readonly string[];
  module_access: readonly OsModule[];
  module_roles: ReadonlyArray<{ module: OsModule; role: string }>;
  admissions_roles: readonly string[];
  hasActiveFacultyProfile?: boolean;
}): UserCampusEditPolicy {
  if (
    input.platform_roles.includes("GLOBAL_SUPER_ADMIN") ||
    input.platform_roles.includes("SUPER_ADMIN")
  ) {
    return {
      editable: false,
      mode: "none",
      reason:
        "Global Super Admin access covers every campus and is not stored as a campus assignment.",
    };
  }

  const hasAcademicsStaff =
    input.platform_roles.includes("FACULTY") ||
    input.platform_roles.includes("FACULTY_COORDINATOR") ||
    input.module_roles.some(
      (item) => item.module === "ACADEMICS" && item.role === "MODULE_ADMIN",
    ) ||
    input.hasActiveFacultyProfile === true;

  const hasAdmissions =
    input.admissions_roles.length > 0 ||
    input.module_roles.some((item) => item.module === "ADMISSIONS") ||
    input.module_access.includes("ADMISSIONS");

  const hasPlacements =
    input.platform_roles.includes("PLACEMENT_COORDINATOR") ||
    input.module_roles.some((item) => item.module === "PLACEMENTS") ||
    input.module_access.includes("PLACEMENTS");

  const hasNonAcademics = hasAdmissions || hasPlacements;
  const hasNonPlacements = hasAdmissions || hasAcademicsStaff;

  if (input.platform_roles.includes("STUDENT") && !hasAcademicsStaff && !hasNonAcademics) {
    return {
      editable: false,
      mode: "none",
      reason: "Student campus changes are managed through Student Campus Transfers.",
    };
  }

  if (hasAcademicsStaff && !hasNonAcademics) {
    return {
      editable: true,
      mode: "multi",
      module: "ACADEMICS",
      note: "Academics Admins, Coordinators, and Faculty can hold multiple active campuses. Existing roles, module access, email, and historical records are preserved.",
    };
  }

  if (hasPlacements && !hasNonPlacements) {
    return {
      editable: true,
      mode: "multi",
      module: "PLACEMENTS",
      note: "Placements Heads/Admins and Placements Coordinators can hold multiple active campuses. Existing roles, module access, email, and historical records are preserved.",
    };
  }

  if (hasNonAcademics) {
    return {
      editable: true,
      mode: "single",
      module: hasAdmissions ? "ADMISSIONS" : "PLACEMENTS",
      note: "Admissions and mixed-module users remain restricted to a single campus. Existing roles, module access, email, and historical records are preserved.",
    };
  }

  return {
    editable: false,
    mode: "none",
    reason: "Assign an eligible staff or module role before managing campus memberships.",
  };
}
