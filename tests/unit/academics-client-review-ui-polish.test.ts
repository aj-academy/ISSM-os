import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics final client-review UI polish", () => {
  it("removes client-review cleanup messaging from Setup", () => {
    const workspace = read("src/components/academic/academic-workspace.tsx");
    expect(workspace).not.toContain("ArchiveDummyProgrammesButton");
    expect(workspace).not.toContain("Client review cleanup");
    expect(workspace).toContain("Programmes are shared institution-wide masters"); expect(workspace).toContain("MBA, PGPM"); expect(workspace).toContain("scoped to your active campus");
  });

  it("supports collapsible academics sidebar + accordion groups", () => {
    const shell = read("src/components/layout/issm-app-shell.tsx");
    expect(shell).toContain("issm.academics.sidebarCollapsed");
    expect(shell).toContain("issm-academics-sidebar-toggle");
    expect(shell).toContain("accordionGroups");
    expect(shell).toContain("Collapse sidebar");
    expect(shell).toContain("Expand sidebar");

    const nav = read("src/components/layout/issm-sidebar-nav.tsx");
    expect(nav).toContain("issm-nav-group-toggle");
    expect(nav).toContain("aria-expanded");

    const css = read("src/app/globals.css");
    expect(css).toContain(".issm-shell-academics .issm-academics-sidebar-toggle");
    // Keep the toggle inside the sidebar shell (overflow:hidden) so it stays clickable.
    expect(css).toContain("right: 2px");
    expect(css).toContain(".issm-shell-academics .issm-academics-sidebar-toggle-row");
    expect(css).toMatch(/issm-academics-sidebar-toggle-row[\s\S]*?position:\s*absolute/);
    expect(css).toMatch(/issm-academics-sidebar-toggle-row[\s\S]*?top:\s*14px/);
  });

  it("uses icon actions helpers across Academics lists", () => {
    const icons = read("src/components/academic/academic-icon-action.tsx");
    expect(icons).toContain("AcademicIconAction");
    expect(icons).toContain("AcademicIconLink");
    expect(icons).toContain("aria-label");

    expect(read("src/components/people/people-workspace.tsx")).toContain("PeopleDeskDataTable");
    expect(read("src/components/academics/desk/people-desk-data-table.tsx")).toContain("AcademicIconActions");
    expect(read("src/components/academic/academic-workspace.tsx")).toContain("AcademicIconAction");
    expect(read("src/components/academic-marks/marks-list-view.tsx")).toContain("AcademicIconAction");
  });

  it("role dashboards use metric bars and fewer clutter actions", () => {
    expect(read("src/app/(protected)/academics/admin/page.tsx")).toContain("AdminDashboardDesk");
    const adminDesk = read("src/components/dashboard/admin-dashboard-desk.tsx");
    expect(adminDesk).toContain("DashboardMetricBars");
    expect(adminDesk).not.toContain('title="Do next"');
    for (const file of [
      "src/app/(protected)/coordinator/page.tsx",
      "src/app/(protected)/faculty/page.tsx",
      "src/app/(protected)/student/page.tsx",
    ]) {
      const src = read(file);
      expect(src).toContain("DashboardMetricBars");
      expect(src).not.toContain('title="Do next"');
    }
  });
});
