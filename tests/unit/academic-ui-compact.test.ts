import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics strict compact UI contracts", () => {
  const css = read("src/app/globals.css");
  const button = read("src/components/ui/button.tsx");
  const people = read("src/components/people/people-workspace.tsx");
  const peopleTable = read("src/components/academics/desk/people-desk-data-table.tsx");
  const masters = read("src/components/academic/academic-workspace.tsx");
  const setupTable = read("src/components/academics/desk/setup-desk-data-table.tsx");
  const pendingTable = read("src/components/academics/desk/pending-mappings-desk-table.tsx");
  const enrolmentsDesk = read("src/components/academics/desk/coordinator-enrolments-desk.tsx");
  const pagination = read("src/components/academic/academic-pagination.tsx");
  const mappings = read("src/app/(protected)/academics/admin/mappings/page.tsx");
  const scheduling = read("src/components/academic-scheduling/academic-scheduling-page.tsx");
  const pending = read("src/app/(protected)/academics/admin/pending-mappings/page.tsx");
  const enrolments = read("src/app/(protected)/coordinator/enrolments/page.tsx");
  const facultyTimetable = read("src/app/(protected)/faculty/timetable/page.tsx");
  const studentProfile = read("src/app/(protected)/student/profile/page.tsx");
  const admissionsTeam = read("src/components/admissions/team-workspace.tsx");
  const placementDrive = read("src/components/placement/drive-workspace.tsx");
  const placementTable = read("src/components/placement/placement-table.tsx");

  it("ACADEMIC-COMPACT-01 Table body is 13px (Academics-scoped)", () => {
    expect(css).toMatch(/--academic-table-size:\s*13px/);
    expect(css).toMatch(/--academic-body-size:\s*13px/);
    expect(css).toMatch(
      /\.issm-shell-academics[\s\S]*\.issm-table-wrap td[\s\S]*font-size:\s*var\(--academic-table-size\)/,
    );
  });

  it("ACADEMIC-COMPACT-02 Table headers <=12px", () => {
    expect(css).toMatch(/--academic-table-header-size:\s*12px/);
    expect(css).toMatch(
      /\.issm-shell-academics[\s\S]*\.issm-table-wrap th[\s\S]*font-size:\s*var\(--academic-table-header-size\)/,
    );
  });

  it("ACADEMIC-COMPACT-03 Row buttons are compact", () => {
    const iconActions = read("src/components/academic/academic-icon-action.tsx");
    expect(button).toContain('row: "h-7');
    expect(button).toContain("text-[12px]");
    expect(iconActions).toContain('size="row"');
    expect(peopleTable).toContain("AcademicIconActions");
    expect(masters).toContain("AcademicIconActions");
  });

  it("ACADEMIC-COMPACT-04 Page action buttons are compact", () => {
    expect(button).toContain('compact: "h-8');
    expect(button).toContain("text-[13px]");
    expect(people).toContain('size="compact"');
    expect(masters).toContain('size="compact"');
  });

  it("ACADEMIC-COMPACT-05 Search/select controls are compact", () => {
    expect(peopleTable).toContain("IssmDataTable");
    expect(masters).toContain("academicsDeskSelectClass");
    expect(css).toMatch(/\.issm-shell-academics[\s\S]*max-height:\s*36px/);
  });

  it("ACADEMIC-COMPACT-06 Duplicate Faculty inner heading removed", () => {
    const staffInviteWizard = read("src/components/academic/academics-staff-invite-wizard.tsx");
    expect(people).not.toContain('<h2 className="academic-section-title">{title}</h2>');
    expect(people).toContain("Import Students");
    expect(people).toContain("Import Faculty");
    expect(people).toContain("Add Student");
    expect(people).toContain("Staff Invitations");
    expect(people).not.toContain("Add Faculty");
    expect(people).not.toContain("Program Coordinator");
    expect(peopleTable).not.toContain("Directory only — not teaching-eligible");
    expect(staffInviteWizard).toContain("Add User");
  });

  it("ACADEMIC-COMPACT-07 Duplicate Students inner heading removed", () => {
    expect(people).not.toMatch(/academic-section-title/);
    expect(people).toContain('kind === "students"');
  });

  it("ACADEMIC-COMPACT-08 Technical server-pagination helper text removed", () => {
    expect(people).not.toContain("Search and pagination run on the server");
    expect(people).not.toContain("Academic placement is not stored on these profiles");
    expect(mappings).not.toContain("Server-side filters");
    expect(masters).not.toContain("Manage programmes offered by the institution");
  });

  it("ACADEMIC-COMPACT-09 White table header", () => {
    expect(css).toMatch(
      /\.issm-shell-academics[\s\S]*\.issm-table-wrap th[\s\S]*background:\s*#fff/,
    );
    expect(css).toMatch(/\.academic-table th[\s\S]*background:\s*#fff/);
  });

  it("ACADEMIC-COMPACT-10 No tinted table body backgrounds", () => {
    const academicsShellStart = css.indexOf(".issm-shell-academics");
    const nextUnrelated = css.indexOf("/* Shared IssmDataTable", academicsShellStart);
    const academicsCss =
      nextUnrelated > academicsShellStart
        ? css.slice(academicsShellStart, nextUnrelated)
        : css.slice(academicsShellStart, academicsShellStart + 8000);
    expect(academicsCss).toMatch(
      /\.issm-shell-academics[\s\S]*\.issm-table-wrap th,\s*\.issm-shell-academics \.issm-table-wrap td[\s\S]*background:\s*transparent/,
    );
    expect(academicsCss).not.toMatch(/tbody td[\s\S]*background:\s*#f/);
  });

  it("ACADEMIC-COMPACT-11 Admin operational pages consistent", () => {
    expect(people).toContain("PeopleDeskDataTable");
    expect(peopleTable).toContain("IssmDataTable");
    expect(masters).toContain("SetupDeskDataTable");
    expect(setupTable).toContain("IssmDataTable");
    expect(scheduling).toContain("TeachingAssignmentsWorkspace");
    expect(mappings).toContain("Compatibility redirect");
    expect(pending).toContain("PendingMappingsDeskTable");
    expect(pendingTable).toContain("IssmDataTable");
    expect(pending).not.toContain("Imported students with pending placement");
  });

  it("ACADEMIC-COMPACT-12 Coordinator consistent", () => {
    expect(enrolments).toContain("CoordinatorEnrolmentsDesk");
    expect(enrolmentsDesk).toContain("IssmDataTable");
    expect(enrolments).not.toContain("RLS and server checks");
    expect(enrolments).not.toContain("Students in your academic scope");
  });

  it("ACADEMIC-COMPACT-13 Faculty consistent", () => {
    expect(read("src/app/(protected)/faculty/layout.tsx")).toContain("DashboardShell");
    expect(facultyTimetable).not.toContain("DashboardShell");
    expect(css).toContain("issm-shell-academics");
  });

  it("ACADEMIC-COMPACT-14 Student consistent", () => {
    expect(read("src/app/(protected)/student/layout.tsx")).toContain("DashboardShell");
    expect(studentProfile).not.toContain("DashboardShell");
    expect(css).toMatch(/--academic-body-size:\s*13px/);
  });

  it("ACADEMIC-COMPACT-15 Admissions uses shared pagination; placement drives use IssmDataTable", () => {
    expect(admissionsTeam).toContain("DataTablePagination");
    expect(placementDrive).toContain("IssmDataTable");
    expect(placementDrive).toContain('mode="server"');
    expect(placementTable).toContain("PlacementTablePagination");
    expect(placementDrive).not.toContain("issm-shell-academics");
    expect(css).toMatch(/\.issm-table-wrap th,\s*\.issm-table-wrap td[\s\S]*font-size:\s*14px/);
    expect(pagination).toContain("ChevronLeft");
  });
});
