import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { facultyNavLinks, studentNavLinks, coordinatorNavLinks } from "@/components/layout/app-nav-links";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import { resolveSidebarLinks } from "@/lib/navigation/resolve-sidebar-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Faculty + Student UI alignment with Academic Admin", () => {
  const shell = read("src/components/layout/dashboard-shell.tsx");
  const css = read("src/app/globals.css");
  const facultyDash = read("src/app/(protected)/faculty/page.tsx");
  const facultyTimetable = read("src/app/(protected)/faculty/timetable/page.tsx");
  const facultyClassesRedirect = read("src/app/(protected)/faculty/classes/page.tsx");
  const facultyProfile = read("src/app/(protected)/faculty/profile/page.tsx");
  const studentDash = read("src/app/(protected)/student/page.tsx");
  const studentProfile = read("src/app/(protected)/student/profile/page.tsx");
  const studentTimetable = read("src/app/(protected)/student/timetable/page.tsx");
  const coordDash = read("src/app/(protected)/coordinator/page.tsx");
  const adminStudents = read("src/app/(protected)/academics/admin/students/page.tsx");
  const people = read("src/components/people/people-workspace.tsx");

  it("FACULTY-UI-01 Faculty uses same Academics shell as Admin", () => {
    expect(shell).toContain('roleLabel === "Faculty"');
    expect(shell).toContain('chrome={opsChrome ? "academic-admin" : "default"}');
    const facultyLayout = read("src/app/(protected)/faculty/layout.tsx");
    expect(facultyLayout).toContain('roleLabel="Faculty"');
    expect(facultyLayout).toContain("DashboardShell");
    expect(facultyDash).not.toContain("DashboardShell");
    const adminLayout = read("src/app/(protected)/academics/admin/layout.tsx");
    expect(adminLayout).toContain("DashboardShell");
    expect(adminStudents).not.toContain("DashboardShell");
  });

  it("FACULTY-UI-02 Faculty sidebar width = 222px", () => {
    expect(css).toMatch(/\.issm-shell-academics\s*\{[\s\S]*222px/);
  });

  it("FACULTY-UI-03 Every Faculty nav item has icon", () => {
    expect(facultyNavLinks.every((link) => Boolean(link.icon) && link.icon !== "•")).toBe(true);
    expect(resolveSidebarLinks("Faculty", "ACADEMICS").every((link) => Boolean(link.icon))).toBe(true);
  });

  it("FACULTY-UI-04 Faculty active navigation matches Admin", () => {
    expect(css).toContain(".issm-nav-btn-active");
    expect(resolveSidebarLinks("Admin", "ACADEMICS")).toEqual(academicsAdminNavLinks);
    expect(resolveSidebarLinks("Faculty", "ACADEMICS")).toEqual(facultyNavLinks);
  });

  it("FACULTY-UI-05 Faculty main content padding matches Admin", () => {
    expect(css).toMatch(/\.issm-shell-academics \.issm-content\s*\{[\s\S]*padding:\s*14px 16px/);
  });

  it("FACULTY-UI-06 Faculty Timetable remains; obsolete Classes route redirects", () => {
    expect(css).toMatch(/--academic-body-size:\s*13px/);
    expect(css).toMatch(/--academic-table-size:\s*13px/);
    expect(facultyTimetable).toContain("MyTimetableCalendar");
    expect(facultyClassesRedirect).toContain("redirect");
    expect(facultyClassesRedirect).toContain("/academics/faculty/timetable");
  });

  it("FACULTY-UI-07 Faculty duplicate headings removed", () => {
    const facultyLayout = read("src/app/(protected)/faculty/layout.tsx");
    expect(facultyLayout).toContain("suppressPageTitle");
    expect(facultyClassesRedirect).not.toContain("Active assignments");
    expect(facultyClassesRedirect).not.toContain("These come only from ACTIVE faculty_assignments");
    expect(facultyProfile).not.toContain("cannot be edited here");
  });

  it("STUDENT-UI-01 Student uses same Academics shell as Admin", () => {
    expect(shell).toContain('roleLabel === "Student"');
    const studentLayout = read("src/app/(protected)/student/layout.tsx");
    expect(studentLayout).toContain('roleLabel="Student"');
    expect(studentLayout).toContain("DashboardShell");
    expect(studentDash).not.toContain("DashboardShell");
  });

  it("STUDENT-UI-02 Student sidebar width = 222px", () => {
    expect(css).toMatch(/\.issm-shell-academics\s*\{[\s\S]*222px/);
  });

  it("STUDENT-UI-03 Every Student nav item has icon", () => {
    expect(studentNavLinks.every((link) => Boolean(link.icon) && link.icon !== "•")).toBe(true);
    expect(resolveSidebarLinks("Student", "ACADEMICS").every((link) => Boolean(link.icon))).toBe(true);
  });

  it("STUDENT-UI-04 Student active navigation matches Admin", () => {
    expect(css).toContain("var(--issm-brand-soft)");
    expect(resolveSidebarLinks("Student", "ACADEMICS")).toEqual(studentNavLinks);
  });

  it("STUDENT-UI-05 Student main-content padding matches Admin", () => {
    expect(css).toMatch(/\.issm-shell-academics \.issm-content\s*\{[\s\S]*padding:\s*14px 16px/);
    expect(studentDash).not.toContain("max-w-xl");
    expect(studentTimetable).not.toContain("max-w-xl");
  });

  it("STUDENT-UI-06 Student strict typography applied", () => {
    expect(css).toMatch(/--academic-body-size:\s*13px/);
    expect(studentProfile).toContain("academic-table");
  });

  it("STUDENT-UI-07 Student duplicate headings removed", () => {
    const studentLayout = read("src/app/(protected)/student/layout.tsx");
    expect(studentLayout).toContain("suppressPageTitle");
    expect(studentProfile).not.toContain("Profile IDs from the browser are not trusted");
    expect(studentTimetable).not.toContain("Drafts are hidden");
  });

  it("ACADEMICS-UI-ROLE-01 All four Academic roles use one consistent visual shell", () => {
    expect(shell).toContain('roleLabel === "Faculty Coordinator"');
    expect(shell).toContain('roleLabel === "Faculty"');
    expect(shell).toContain('roleLabel === "Student"');
    expect(shell).toContain('roleLabel === "Admin"');
    expect(read("src/app/(protected)/coordinator/layout.tsx")).toContain("suppressPageTitle");
    expect(read("src/app/(protected)/faculty/layout.tsx")).toContain("suppressPageTitle");
    expect(read("src/app/(protected)/student/layout.tsx")).toContain("suppressPageTitle");
    expect(coordinatorNavLinks.every((link) => Boolean(link.icon))).toBe(true);
    expect(facultyNavLinks.every((link) => Boolean(link.icon))).toBe(true);
    expect(studentNavLinks.every((link) => Boolean(link.icon))).toBe(true);
  });

  it("ACADEMICS-UI-ROLE-02 Authorization remains role-specific", () => {
    expect(facultyDash).toContain('guardRoleRoute(["FACULTY"])');
    expect(studentDash).toContain('guardRoleRoute(["STUDENT"])');
    expect(coordDash).toContain('guardRoleRoute(["FACULTY_COORDINATOR"])');
    expect(facultyDash).not.toContain("MODULE_ADMIN");
    expect(studentDash).not.toContain("FACULTY_COORDINATOR");
    expect(studentDash).not.toContain("MODULE_ADMIN");
    expect(people).not.toContain("Search and pagination run on the server");
    expect(adminStudents).toContain('kind="students"');
  });
});
