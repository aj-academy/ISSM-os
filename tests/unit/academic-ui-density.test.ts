import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics UI density standardization contracts", () => {
  const css = read("src/app/globals.css");
  const shell = read("src/components/layout/issm-app-shell.tsx");
  const people = read("src/components/people/people-workspace.tsx");
  const peopleTable = read("src/components/academics/desk/people-desk-data-table.tsx");
  const masters = read("src/components/academic/academic-workspace.tsx");
  const setupTable = read("src/components/academics/desk/setup-desk-data-table.tsx");
  const button = read("src/components/ui/button.tsx");
  const adminDash = read("src/app/(protected)/academics/admin/page.tsx");
  const adminDesk = read("src/components/dashboard/admin-dashboard-desk.tsx");
  const admissionsTeam = read("src/components/admissions/team-workspace.tsx");
  const placementDrive = read("src/components/placement/drive-workspace.tsx");
  const placementPagination = read("src/components/placement/placement-table.tsx");

  it("ACADEMIC-UI-01 Students table uses Academics-scoped compact typography (13px body)", () => {
    expect(css).toMatch(/--academic-table-size:\s*13px/);
    expect(css).toMatch(/\.issm-shell-academics[\s\S]*\.issm-table-wrap td[\s\S]*font-size:\s*var\(--academic-table-size\)/);
    expect(peopleTable).toContain("IssmDataTable");
    expect(people).toContain("PeopleDeskDataTable");
  });

  it("ACADEMIC-UI-02 Students actions use compact button sizing", () => {
    expect(button).toContain('row: "h-7');
    expect(button).toContain('compact: "h-8');
    expect(peopleTable).toContain("AcademicIconActions");
    expect(people).toContain('size="compact"');
    expect(read("src/components/academic/academic-icon-action.tsx")).toContain('size="row"');
  });

  it("ACADEMIC-UI-03 Table header background is white", () => {
    expect(css).toMatch(/\.issm-table-wrap th[\s\S]*background:\s*#fff/);
    expect(css).toMatch(/\.academic-table th[\s\S]*background:\s*#fff/);
    expect(masters).not.toMatch(/bg-\[var\(--issm-canvas/);
  });

  it("ACADEMIC-UI-04 Table body has no tinted default backgrounds", () => {
    expect(css).toMatch(/\.issm-table-wrap th,\s*\.issm-table-wrap td[\s\S]*background:\s*transparent/);
  });

  it("ACADEMIC-UI-05 Columns align correctly with actions right", () => {
    expect(css).toContain("academic-col-actions");
    expect(peopleTable).toContain('className="academic-col-actions');
    expect(setupTable).toContain("academic-col-actions");
  });

  it("ACADEMIC-UI-06 People lists use shared IssmDataTable pagination", () => {
    const sharedPagination = read("src/components/data-table/data-table-pagination.tsx");
    expect(sharedPagination).toContain("‹ Previous");
    expect(sharedPagination).toContain("Next ›");
    expect(sharedPagination).toContain('aria-label="Previous page"');
    expect(sharedPagination).toContain('aria-label="Next page"');
    expect(peopleTable).toContain("IssmDataTable");
    expect(peopleTable).toContain('mode="server"');
    expect(people).toContain("Status filter");
  });

  it("ACADEMIC-UI-07/08 Pagination preserves page/search/filter via href builders", () => {
    expect(people).toContain("params.set(\"search\"");
    expect(people).toContain("params.set(\"status\"");
    expect(people).toContain("params.set(\"page\"");
    expect(masters).toContain("params.set(\"tab\"");
    expect(masters).toContain("params.set(\"search\"");
  });

  it("ACADEMIC-UI-09 Academic Masters tables use same table shell", () => {
    expect(masters).toContain("SetupDeskDataTable");
    expect(setupTable).toContain("IssmDataTable");
    expect(setupTable).toContain("lead-desk-datatable");
    expect(setupTable).toContain("defaultPageSize={pageSize}");
  });

  it("ACADEMIC-UI-10 Coordinator tables use same standard", () => {
    const enrolments = read("src/app/(protected)/coordinator/enrolments/page.tsx");
    const enrolmentsDesk = read("src/components/academics/desk/coordinator-enrolments-desk.tsx");
    expect(enrolments).toContain("CoordinatorEnrolmentsDesk");
    expect(enrolmentsDesk).toContain("IssmDataTable");
    expect(enrolmentsDesk).toContain("lead-desk-datatable");
  });

  it("ACADEMIC-UI-13 Academics sidebar is narrower (scoped)", () => {
    expect(shell).toContain("issm-shell-academics");
    expect(shell).toContain('module === "ACADEMICS"');
    expect(css).toContain(".issm-shell-academics");
    expect(css).toMatch(/\.issm-shell-academics\s*\{[\s\S]*222px/);
    expect(css).toMatch(/\.issm-shell\s*\{[\s\S]*258px/);
  });

  it("ACADEMIC-UI-14 Academic Admin dashboard content structure unchanged", () => {
    const layout = read("src/app/(protected)/academics/admin/layout.tsx");
    expect(adminDash).toContain("AdminDashboardDesk");
    expect(adminDesk).toContain("Academic Structure");
    expect(adminDesk).toContain("Overview");
    expect(adminDesk).toContain("DashboardMetricBars");
    expect(adminDesk).toContain("TodaysClassesPanel");
    expect(layout).toContain("suppressPageTitle");
  });

  it("ACADEMIC-UI-15 Admissions uses shared pagination; placement drives use IssmDataTable", () => {
    expect(admissionsTeam).toContain("DataTablePagination");
    expect(placementDrive).toContain("IssmDataTable");
    expect(placementDrive).toContain('mode="server"');
    expect(read("src/components/data-table/data-table-pagination.tsx")).toContain("Next ›");
    expect(placementPagination).toContain("PlacementTablePagination");
    expect(admissionsTeam).not.toContain("AcademicPagination");
    expect(placementDrive).not.toContain("issm-shell-academics");
  });
});
