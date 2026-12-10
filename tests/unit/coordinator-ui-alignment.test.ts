import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { coordinatorNavLinks } from "@/components/layout/app-nav-links";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Faculty Coordinator UI alignment with Academic Admin", () => {
  const shell = read("src/components/layout/dashboard-shell.tsx");
  const appShell = read("src/components/layout/issm-app-shell.tsx");
  const css = read("src/app/globals.css");
  const coordDash = read("src/app/(protected)/coordinator/page.tsx");
  const enrolments = read("src/app/(protected)/coordinator/enrolments/page.tsx");
  const mappings = read("src/app/(protected)/coordinator/mappings/page.tsx");
  const scheduling = read("src/app/(protected)/coordinator/scheduling/page.tsx");
  const schedulingView = read("src/components/academic-scheduling/academic-scheduling-page.tsx");
  const teachingWorkspace = read(
    "src/components/academic-mapping/teaching-assignments-workspace.tsx",
  );
  const adminStudents = read("src/app/(protected)/academics/admin/students/page.tsx");
  const people = read("src/components/people/people-workspace.tsx");

  it("COORD-UI-01 Coordinator uses same Academics shell as Admin", () => {
    expect(shell).toContain('roleLabel === "Faculty Coordinator"');
    expect(shell).toContain('chrome={opsChrome ? "academic-admin" : "default"}');
    expect(appShell).toContain("issm-shell-academics");
    const coordLayout = read("src/app/(protected)/coordinator/layout.tsx");
    expect(coordLayout).toContain('roleLabel="Faculty Coordinator"');
    expect(coordLayout).toContain("DashboardShell");
    expect(coordDash).not.toContain("DashboardShell");
    const adminLayout = read("src/app/(protected)/academics/admin/layout.tsx");
    expect(adminLayout).toContain("DashboardShell");
    expect(adminStudents).not.toContain("DashboardShell");
  });

  it("COORD-UI-02 Sidebar width = 222px", () => {
    expect(css).toMatch(/\.issm-shell-academics\s*\{[\s\S]*222px/);
  });

  it("COORD-UI-03 Every Coordinator nav item has icon", () => {
    expect(coordinatorNavLinks.length).toBeGreaterThan(0);
    for (const link of coordinatorNavLinks) {
      expect(link.icon, `${link.key} missing icon`).toBeTruthy();
      expect(link.icon).not.toBe("â€¢");
    }
    const resolved = resolveSidebarLinks("Faculty Coordinator", "ACADEMICS");
    expect(resolved.every((link) => Boolean(link.icon))).toBe(true);
  });

  it("COORD-UI-04 Active nav style matches Admin", () => {
    expect(css).toContain(".issm-nav-btn-active");
    expect(css).toContain("var(--issm-brand-soft)");
    expect(appShell).toContain("IssmSidebarNav");
    expect(resolveSidebarLinks("Admin", "ACADEMICS")).toEqual(academicsAdminNavLinks);
  });

  it("COORD-UI-05 Main-content padding matches Admin", () => {
    expect(css).toMatch(/\.issm-shell-academics \.issm-content\s*\{[\s\S]*padding:\s*14px 16px/);
  });

  it("COORD-UI-06 Page-title typography matches Admin", () => {
    expect(css).toMatch(/--academic-title-size:\s*20px/);
    expect(css).toMatch(/\.issm-shell-academics \.issm-page-head h1\s*\{[\s\S]*var\(--academic-title-size\)/);
    expect(read("src/app/(protected)/coordinator/layout.tsx")).toContain("suppressPageTitle");
  });

  it("COORD-UI-07 Coordinator table body = 13px", () => {
    const enrolmentsDesk = read("src/components/academics/desk/coordinator-enrolments-desk.tsx");
    expect(css).toMatch(/--academic-table-size:\s*13px/);
    expect(enrolments).toContain("CoordinatorEnrolmentsDesk");
    expect(enrolmentsDesk).toContain("IssmDataTable");
    expect(scheduling).toContain("/academics/coordinator/timetable");
    expect(read("src/app/(protected)/coordinator/timetable/page.tsx")).toContain(
      "TimetableManagerWorkspace",
    );
    expect(schedulingView).toContain("TeachingAssignmentsWorkspace");
    expect(mappings).toContain("Compatibility redirect");
    expect(teachingWorkspace).toContain("Teaching Assignments");
  });

  it("COORD-UI-08 Coordinator table header = 12px", () => {
    expect(css).toMatch(/--academic-table-header-size:\s*12px/);
  });

  it("COORD-UI-09 Coordinator buttons match compact Admin dimensions", () => {
    const enrolmentsDesk = read("src/components/academics/desk/coordinator-enrolments-desk.tsx");
    expect(teachingWorkspace).toContain('size="compact"');
    expect(enrolmentsDesk).toContain("AcademicIconLink");
    expect(enrolmentsDesk).toContain('data-action="VIEW"');
    expect(read("src/components/academic/academic-icon-action.tsx")).toContain('size="row"');
    expect(read("src/components/ui/button.tsx")).toContain('compact: "h-8');
    expect(read("src/components/ui/button.tsx")).toContain('row: "h-7');
  });

  it("COORD-UI-10 Pagination uses shared DataTablePagination where applicable", () => {
    expect(teachingWorkspace).toContain("DataTablePagination");
    expect(read("src/components/data-table/data-table-pagination.tsx")).toContain("‹ Previous");
  });

  it("COORD-UI-11 No duplicate Coordinator page headings", () => {
    expect(enrolments).not.toContain("academic-section-title");
    expect(mappings).not.toContain("Assignments in your scope");
    expect(read("src/app/(protected)/coordinator/layout.tsx")).toContain("suppressPageTitle");
  });

  it("COORD-UI-12 Admin UI unchanged", () => {
    const peopleTable = read("src/components/academics/desk/people-desk-data-table.tsx");
    expect(adminStudents).toContain('kind="students"');
    expect(people).toContain('size="compact"');
    expect(people).toContain("PeopleDeskDataTable");
    expect(peopleTable).toContain("IssmDataTable");
    expect(people).not.toContain("Search and pagination run on the server");
    expect(css).toMatch(/\.issm-shell-academics\s*\{[\s\S]*222px/);
  });

  it("COORD-UI-13 Coordinator authorization unchanged", () => {
    expect(coordDash).toContain('guardRoleRoute(["FACULTY_COORDINATOR"])');
    expect(enrolments).toContain('guardRoleRoute(["FACULTY_COORDINATOR"])');
    expect(mappings).toContain('guardRoleRoute(["FACULTY_COORDINATOR"])');
    expect(coordDash).not.toContain("MODULE_ADMIN");
    expect(coordDash).not.toContain("GLOBAL_SUPER_ADMIN");
    expect(read("src/app/(protected)/coordinator/layout.tsx")).toContain(
      'roleLabel="Faculty Coordinator"',
    );
  });
});
