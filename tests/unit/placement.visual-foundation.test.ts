import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  placementsAdminNavLinks,
  placementsCoordinatorNavLinks,
} from "@/lib/navigation/module-links";
import { workspaceForModuleRole } from "@/lib/auth/login-roles";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement visual foundation contracts", () => {
  it("staff sidebar is Dashboard / Companies / Drives without role destinations", () => {
    expect(placementsAdminNavLinks.map((l) => l.label)).toEqual([
      "Dashboard",
      "Companies",
      "Drives",
    ]);
    expect(placementsCoordinatorNavLinks.map((l) => l.label)).toEqual([
      "Dashboard",
      "Companies",
      "Drives",
    ]);
    expect(placementsAdminNavLinks.some((l) => /Placement Head/i.test(l.label))).toBe(false);
    expect(placementsCoordinatorNavLinks.some((l) => /Coordinator/i.test(l.label))).toBe(false);
    expect(placementsAdminNavLinks.map((l) => l.icon)).toEqual(["⌂", "▣", "▶"]);
    expect(placementsCoordinatorNavLinks.map((l) => l.icon)).toEqual(["⌂", "▣", "▶"]);
  });

  it("Head and Coordinator land on the Placement dashboard", () => {
    expect(workspaceForModuleRole("PLACEMENTS", "MODULE_ADMIN")).toBe("/placements/dashboard");
    expect(workspaceForModuleRole("PLACEMENTS", "PLACEMENT_COORDINATOR")).toBe(
      "/placements/dashboard",
    );
  });

  it("compatibility admin/coordinator routes redirect after authorization", () => {
    const admin = read("src/app/(protected)/placements/admin/page.tsx");
    const coordinator = read("src/app/(protected)/placements/coordinator/page.tsx");
    expect(admin).toContain("redirect(PLACEMENTS_DASHBOARD)");
    expect(admin).toContain("guardModuleRoleRoute");
    expect(admin).toContain("MODULE_ADMIN");
    expect(coordinator).toContain("redirect(PLACEMENTS_DASHBOARD)");
    expect(coordinator).toContain("PLACEMENT_COORDINATOR");
  });

  it("suppresses the shared topbar divider via a Placement-owned layout only", () => {
    const layout = read("src/app/(protected)/placements/layout.tsx");
    expect(layout).toContain(".issm-topbar{border-bottom:none}");
    // Shared shell/globals stay untouched: divider still defined centrally.
    const globals = read("src/app/globals.css");
    expect(globals).toContain("border-bottom: 1px solid var(--issm-line)");
  });

  it("staff dashboard uses the ISSM red/blue/white palette without AcademicPagination", () => {
    const staff = read("src/components/placement/placement-role-summaries.tsx");
    const dashboard = read("src/app/(protected)/placements/dashboard/page.tsx");
    expect(staff).toContain("#E31E24");
    expect(staff).toContain("#173B67");
    expect(staff).toContain("#102A43");
    expect(staff).toContain("#F6F8FB");
    expect(staff).toContain("View drives");
    expect(staff).toContain("View companies");
    expect(staff).toContain("View active drives");
    expect(staff).toContain("companyTotal");
    expect(staff).not.toContain("AcademicPagination");
    expect(staff).not.toMatch(/#22c55e|#8b5cf6|#eab308/i);
    expect(dashboard).toContain("PlacementStaffSummaryCards");
    expect(dashboard).not.toContain("globals.css");
  });

  it("preserves Drive Workspace and includes Interviews tab for Phase 8", () => {
    const chrome = read("src/components/placement/drive-workspace-chrome.tsx");
    const nav = read("src/lib/placement/drive-workspace-nav.ts");
    expect(chrome).toContain("Drive workspace");
    expect(nav).toContain("selection-stages");
    expect(nav).toContain('key: "interviews"');
    expect(chrome).toContain("driveWorkspaceTabs");
  });
});
