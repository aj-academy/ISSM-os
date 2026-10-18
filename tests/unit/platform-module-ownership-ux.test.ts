import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  moduleAdminHandoffNote,
  moduleAdminOpenHref,
  ONBOARDING_ROLES_BY_MODULE,
} from "@/lib/super-admin/onboarding-roles";
import { moduleAdminDisplayLabel } from "@/lib/super-admin/role-labels";
import { globalSuperAdminNavLinks } from "@/lib/navigation/global-super-admin-links";
import { placementsAdminNavLinks } from "@/lib/navigation/module-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Platform module ownership UX", () => {
  it("Super Admin onboarding remains Module Admin only", () => {
    expect(ONBOARDING_ROLES_BY_MODULE.ACADEMICS).toEqual(["MODULE_ADMIN"]);
    expect(ONBOARDING_ROLES_BY_MODULE.ADMISSIONS).toEqual(["MODULE_ADMIN"]);
    expect(ONBOARDING_ROLES_BY_MODULE.PLACEMENTS).toEqual(["MODULE_ADMIN"]);
  });

  it("Module Admin business labels remain and live under Users", () => {
    expect(globalSuperAdminNavLinks.some((link) => link.label === "Module Administration")).toBe(
      false,
    );
    expect(globalSuperAdminNavLinks.some((link) => link.label === "Users")).toBe(true);
    expect(moduleAdminDisplayLabel("ACADEMICS")).toBe("Academics Admin");
    expect(moduleAdminDisplayLabel("ADMISSIONS")).toBe("Admissions Admin");
    expect(moduleAdminDisplayLabel("PLACEMENTS")).toBe("Placement Admin");
  });

  it("Module Admin workspace offers Manage Admins and fixed module admin role", () => {
    const ui = read("src/components/super-admin/module-admins-workspace.tsx");
    expect(ui).toContain("Manage Admins");
    expect(ui).toContain("Module Admins manage their own teams");
    expect(ui).toContain("Faculty, Faculty Coordinators, Counsellors");
    expect(ui).toContain("Add Module Admin");
    expect(ui).toContain("moduleAdminHandoffNote");
    expect(ui).not.toContain("COUNSELLOR");
    expect(ui).not.toContain('"FACULTY_COORDINATOR"');
    expect(ui).not.toContain('"PLACEMENT_COORDINATOR"');
  });

  it("handoffs route into module-owned team surfaces", () => {
    expect(moduleAdminOpenHref("ACADEMICS")).toBe("/academics/admin/scopes");
    expect(moduleAdminOpenHref("ADMISSIONS")).toBe("/admissions/team");
    expect(moduleAdminOpenHref("PLACEMENTS")).toBe("/placements/team");
    expect(moduleAdminHandoffNote("ACADEMICS")).toContain("Academics");
    expect(moduleAdminHandoffNote("PLACEMENTS")).toContain("Placements");
  });

  it("Academics Admin can provision Faculty Coordinator via Staff Access", () => {
    const svc = read("src/server/services/academic-mapping/staff-invite.ts");
    const page = read("src/app/(protected)/academics/admin/scopes/page.tsx");
    expect(svc).toContain("FACULTY_COORDINATOR");
    expect(svc).toContain("requireAcademicAdmin");
    expect(svc).not.toContain("ADMISSIONS");
    expect(svc).not.toContain("PLACEMENTS");
    expect(page).toContain("AcademicsTeamWorkspace");
  });

  it("Placement Admin owns Placement Coordinator team page", () => {
    expect(placementsAdminNavLinks.some((link) => link.href === "/placements/team")).toBe(true);
    const svc = read("src/server/services/placement/team.ts");
    expect(svc).toContain("requireModuleAdmin");
    expect(svc).toContain("PLACEMENT_COORDINATOR");
    expect(svc).not.toContain("assign_module_admin");
    expect(svc).toContain("PLACEMENT_COORDINATOR");
    expect(svc).toContain("requireModuleAdmin(\"PLACEMENTS\")");
  });

  it("Admissions staff management remains the Admissions team surface", () => {
    const team = read("src/components/admissions/team-workspace.tsx");
    expect(team).toContain("Add Staff");
    expect(team).toContain("admissions");
  });
});
