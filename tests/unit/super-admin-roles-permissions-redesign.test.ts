import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EFFECTIVE_CAPABILITIES,
  MATRIX_ROLE_COLUMNS,
  scopeForRole,
} from "@/lib/super-admin/effective-permissions";
import {
  buildStaticRoleCatalogue,
  buildStoredOnlyAdmissionsRole,
  MODULE_SUPPORTED_ROLES,
} from "@/lib/super-admin/governance-catalog";
import { globalSuperAdminNavLinks } from "@/lib/navigation/global-super-admin-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin Roles & Permissions redesign — Phase C", () => {
  const rolesPage = read("src/app/(protected)/super-admin/roles/page.tsx");
  const modulesPage = read("src/app/(protected)/super-admin/modules/page.tsx");
  const permissionsPage = read("src/app/(protected)/super-admin/permissions/page.tsx");
  const rolesUi = read("src/components/super-admin/roles-workspace.tsx");
  const permsUi = read("src/components/super-admin/permissions-workspace.tsx");
  const modulesUi = read("src/components/super-admin/modules-workspace.tsx");
  const governanceSvc = read("src/server/services/global-admin/governance.ts");
  const effective = read("src/lib/super-admin/effective-permissions.ts");
  const catalog = read("src/lib/super-admin/governance-catalog.ts");

  it("discovers and groups catalogue roles without inventing codes", () => {
    const roles = buildStaticRoleCatalogue();
    expect(roles.some((row) => row.code === "GLOBAL_SUPER_ADMIN" && row.group === "Platform")).toBe(
      true,
    );
    expect(roles.some((row) => row.code === "MODULE_ADMIN")).toBe(true);
    expect(roles.some((row) => row.code === "FACULTY_COORDINATOR" && row.group === "Faculty / Teaching")).toBe(
      true,
    );
    expect(roles.some((row) => row.code === "FACULTY" && row.accessScope === "ASSIGNED")).toBe(true);
    expect(roles.some((row) => row.code === "STUDENT" && row.accessScope === "SELF")).toBe(true);
    expect(roles.some((row) => row.code === "PLACEMENT_COORDINATOR" && row.group === "Placement")).toBe(
      true,
    );
    expect(roles.some((row) => row.code === "COUNSELLOR" && row.group === "Admissions")).toBe(true);
    expect(roles.some((row) => row.code === "FINANCE_OFFICER")).toBe(false);
  });

  it("preserves FINANCE_OFFICER as stored-only exact code", () => {
    const stored = buildStoredOnlyAdmissionsRole("FINANCE_OFFICER");
    expect(stored.code).toBe("FINANCE_OFFICER");
    expect(stored.label).toBe("FINANCE_OFFICER");
    expect(stored.storedOnly).toBe(true);
    expect(stored.catalogueNote).toContain("not represented in the current TypeScript");
    expect(governanceSvc).toContain("buildStoredOnlyAdmissionsRole");
  });

  it("keeps permission matrix read-only with textual scope labels", () => {
    expect(governanceSvc).toContain('mode: "READ_ONLY"');
    expect(governanceSvc).toContain("EFFECTIVE_CAPABILITIES");
    expect(permsUi).toContain("Read-only Permission Matrix");
    expect(permsUi).toContain("editing is not available");
    expect(permsUi).not.toContain('type="checkbox"');
    expect(permsUi).toContain("Full");
    expect(permsUi).toContain("Campus");
    expect(permsUi).toContain("Assigned");
    expect(permsUi).toContain("Self");
    expect(permsUi).toContain("None");
  });

  it("protects key role capability invariants against auth drift", () => {
    const byKey = Object.fromEntries(EFFECTIVE_CAPABILITIES.map((row) => [row.key, row]));
    expect(scopeForRole(byKey["platform.users.manage"]!, "GLOBAL_SUPER_ADMIN")).toBe("FULL");
    expect(scopeForRole(byKey["platform.users.manage"]!, "FACULTY")).toBe("NONE");
    expect(scopeForRole(byKey["academics.setup.manage"]!, "MODULE_ADMIN")).toBe("CAMPUS");
    expect(scopeForRole(byKey["academics.attendance.submit"]!, "FACULTY")).toBe("ASSIGNED");
    expect(scopeForRole(byKey["academics.student.self"]!, "STUDENT")).toBe("SELF");
    expect(scopeForRole(byKey["academics.setup.manage"]!, "FACULTY_COORDINATOR")).toBe("NONE");
    expect(scopeForRole(byKey["placements.drives.manage"]!, "PLACEMENT_COORDINATOR")).toBe("CAMPUS");
    expect(scopeForRole(byKey["admissions.leads.manage"]!, "COUNSELLOR")).toBe("CAMPUS");
    expect(MATRIX_ROLE_COLUMNS.map((row) => row.code)).toContain("GLOBAL_SUPER_ADMIN");
    expect(effective).toContain("SERVER_GUARD");
    expect(effective).toContain("ASSIGNMENT_SCOPE");
    expect(effective).toContain("SELF_ONLY");
  });

  it("integrates modules into Roles & Permissions and redirects the old route", () => {
    expect(rolesPage).toContain('key: "modules"');
    expect(rolesPage).toContain("listModuleCatalogue");
    expect(modulesPage).toContain('redirect("/super-admin/roles?tab=modules")');
    expect(permissionsPage).toContain('redirect("/super-admin/roles?tab=permissions")');
    expect(modulesUi).toContain("Manage users");
    expect(modulesUi).toContain("/super-admin/users?module=");
    expect(MODULE_SUPPORTED_ROLES.ACADEMICS).toContain("FACULTY");
    expect(MODULE_SUPPORTED_ROLES.PLACEMENTS).toContain("PLACEMENT_COORDINATOR");
  });

  it("removes Modules from primary navigation while keeping Roles & Permissions", () => {
    expect(globalSuperAdminNavLinks.some((link) => link.key === "modules")).toBe(false);
    expect(globalSuperAdminNavLinks.some((link) => link.key === "roles")).toBe(true);
    expect(globalSuperAdminNavLinks.some((link) => link.key === "permissions")).toBe(false);
    const hr = globalSuperAdminNavLinks.find((link) => link.key === "hr");
    expect(hr).toMatchObject({
      href: "/super-admin/hr",
      label: "HR / Biometric",
      group: "HR (Demo)",
    });
    expect(globalSuperAdminNavLinks.map((link) => link.key)).toEqual([
      "dashboard",
      "users",
      "data",
      "data-admissions",
      "data-academics",
      "data-placements",
      "roles",
      "audit",
      "student-login-links",
      "organization",
      "hr",
      "staff-wellbeing",
      "storage",
      "data-protection-trash",
      "data-protection-requests",
      "data-protection-documents",
      "data-protection-retention",
      "data-protection-disaster-recovery",
    ]);
    expect(globalSuperAdminNavLinks.map((link) => link.group)).not.toContain("System");
  });

  it("uses URL state and Phase B search/filter primitives", () => {
    expect(rolesUi).toContain("DataTableSearch");
    expect(rolesUi).toContain("TableHeaderFilter");
    expect(rolesUi).toContain('searchParams.get("q")');
    expect(rolesUi).toContain('searchParams.get("group")');
    expect(permsUi).toContain('searchParams.get("module")');
    expect(modulesUi).toContain('tab", "modules"');
  });

  it("does not hardcode ALU/MUST and stays future-module ready via OS_MODULES", () => {
    for (const src of [rolesUi, permsUi, modulesUi, governanceSvc, catalog, effective]) {
      expect(src).not.toMatch(/Alagappa|Malaysian|\bALU\b|\bMUST\b/);
    }
    expect(governanceSvc).toContain("OS_MODULES");
    expect(governanceSvc).toContain("campusDistribution");
  });

  it("does not regress Phase A Users / invite or Phase B Data routes", () => {
    expect(read("src/components/super-admin/users-workspace.tsx")).toContain("IssmDataTable");
    expect(read("src/components/super-admin/invite-user-wizard.tsx")).toContain("Invite");
    expect(read("src/app/(protected)/super-admin/data/admissions/page.tsx")).toContain("handovers");
    expect(read("src/components/data-table/data-table-search.tsx")).toContain("DataTableSearch");
  });
});

