import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academic Admin dashboard + masters UI contracts", () => {
  const dashboard = read("src/app/(protected)/academics/admin/page.tsx");
  const shell = read("src/components/layout/issm-app-shell.tsx");
  const workspace = read("src/components/academic/academic-workspace.tsx");
  const todays = read("src/components/dashboard/todays-classes-panel.tsx");

  it("dashboard suppresses Admin Dashboard title and includes People tiles", () => {
    const layout = read("src/app/(protected)/academics/admin/layout.tsx");
    expect(layout).toContain("suppressPageTitle");
    expect(dashboard).toContain("Academic Structure");
    expect(dashboard).toContain("Overview");
    expect(dashboard).toContain("Active Enrolments");
    expect(dashboard).toContain("Pending Mappings");
    expect(dashboard).toContain('href: "/academics/admin/academic?tab=programmes"');
    expect(dashboard).toContain("DashboardMetricBars");
  });

  it("academic-admin chrome removes sidebar product title text", () => {
    expect(shell).toContain("issm-brand-logo-only");
    expect(shell).toContain("suppressPageTitle");
    expect(shell).toContain('academicAdminChrome ? null');
  });

  it("today empty state is shown once", () => {
    const matches = todays.match(/No classes scheduled for today/g) ?? [];
    expect(matches.length).toBe(1);
  });

  it("masters use canonical admin routes and subsection labels", () => {
    expect(workspace).toContain("/academics/admin/academic?");
    expect(workspace).not.toContain("/academics-admin/");
    expect(workspace).not.toContain("/academics/super-admin/");
    expect(workspace).toContain("No academic programmes yet. Create MBA or PGPM first");
    expect(workspace).toContain("Add Academic Programme");
    expect(workspace).toContain(
      "Academic Programme → Academic Year → Batch → Semester → Section → Subjects → Specializations",
    );
    expect(workspace).not.toContain("Manage programmes offered by the institution.");
  });
});
