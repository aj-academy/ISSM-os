import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAdmissionsNavLinks } from "@/lib/navigation/module-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const dashboard = read("src/app/(protected)/admissions/dashboard/page.tsx");
const commandCenter = read("src/components/admissions/command-center.tsx");
const team = read("src/app/(protected)/admissions/team/page.tsx");
const workspace = read("src/components/admissions/team-workspace.tsx");
const placementsDash = read("src/app/(protected)/placements/dashboard/page.tsx");
const placementsLayout = read("src/app/(protected)/placements/layout.tsx");
const placementsLogin = read("src/app/(auth)/placements/login/page.tsx");
const academicDash = read("src/server/services/dashboard/super-admin-dashboard.ts");

describe("admissions UI and routing", () => {
  it("protects the Admissions dashboard with the Admissions staff helper", () => {
    expect(dashboard).toContain("guardAdmissionsStaffRoute");
    expect(dashboard).toContain("getAdmissionsCommandCenterMetrics");
    expect(dashboard).toContain("AdmissionsCommandCenter");
    expect(commandCenter).toContain("/admissions/applications");
    expect(dashboard).not.toMatch(/payment|fee|receipt|refund|finance/i);
    expect(dashboard).not.toMatch(/fake|mock data|localStorage/i);
    expect(dashboard).toContain("ctx.canManageTeam");
  });

  it("protects Team Access as Super Admin only and hides it from staff navigation", () => {
    expect(team).toContain("guardAdmissionsSuperAdminRoute");
    expect(getAdmissionsNavLinks(false).some((link) => link.key === "team")).toBe(false);
    expect(getAdmissionsNavLinks(true).some((link) => link.href === "/admissions/team")).toBe(true);
    expect(resolveSidebarLinks("Counsellor", "ADMISSIONS").some((link) => link.key === "team")).toBe(
      false,
    );
    expect(resolveSidebarLinks("Super Admin", "ADMISSIONS").some((link) => link.key === "team")).toBe(
      true,
    );
  });

  it("does not expose global hard delete, applicant creation, or other-module permission controls", () => {
    expect(workspace).not.toMatch(/\bDelete\b/);
    expect(workspace).toContain("Remove from Admissions");
    expect(workspace).not.toContain("createUser");
    expect(workspace).not.toContain("inviteUserByEmail");
    expect(workspace).toContain("inviteAdmissionsStaffAction");
    expect(workspace).toContain("+ Add Staff");
    expect(workspace).not.toContain("ACADEMICS");
    expect(workspace).not.toContain("PLACEMENTS");
    expect(workspace).toContain("Change Admissions Role");
    expect(workspace).toContain("No staff match these filters.");
    expect(workspace).toContain(
      "This removes the staff member from Admissions only. Their user account and other module access will remain.",
    );
  });

  it("does not regress Academics or Placements shells", () => {
    expect(placementsLayout).toContain('guardModuleRoute("PLACEMENTS")');
    expect(placementsLayout).toContain('module="PLACEMENTS"');
    expect(placementsLayout).toContain("DashboardShell");
    expect(placementsDash).toContain('guardModuleRoute("PLACEMENTS")');
    expect(placementsDash).not.toContain('module="PLACEMENTS"');
    expect(placementsDash).not.toContain("DashboardShell");
    expect(placementsDash).toContain("StudentPlacementDashboard");
    expect(placementsLogin).toContain('module="PLACEMENTS"');
    expect(academicDash).toContain("requireAcademicAdmin");
    expect(resolveSidebarLinks("Super Admin", "ACADEMICS").some((link) => link.key === "dashboard")).toBe(
      true,
    );
    expect(
      resolveSidebarLinks("Global Super Admin", "ACADEMICS").some((link) => link.key === "users"),
    ).toBe(true);
    expect(
      resolveSidebarLinks("Super Admin", "PLACEMENTS").some((link) => link.key === "placement-companies"),
    ).toBe(true);
    expect(resolveSidebarLinks("Student", "PLACEMENTS").some((link) => link.key === "my-drives")).toBe(
      true,
    );
  });
});
