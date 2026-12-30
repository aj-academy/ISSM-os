import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics final usability standardization (ACADEMIC-UX)", () => {
  const backLink = read("src/components/academic/academic-back-link.tsx");
  const dialog = read("src/components/academic/academic-dialog.tsx");
  const people = read("src/components/people/people-workspace.tsx");
  const peopleTable = read("src/components/academics/desk/people-desk-data-table.tsx");
  const masters = read("src/components/academic/academic-workspace.tsx");
  const setupTable = read("src/components/academics/desk/setup-desk-data-table.tsx");
  const shell = read("src/components/layout/issm-app-shell.tsx");
  const scroll = read("src/components/layout/academics-sidebar-scroll.tsx");
  const globals = read("src/app/globals.css");
  const adminLinks = read("src/lib/navigation/academics-admin-links.ts");
  const roleLinks = read("src/components/layout/app-nav-links.ts");
  const studentDetail = read("src/app/(protected)/academics/admin/students/[id]/page.tsx");
  const facultyDetail = read("src/app/(protected)/academics/admin/faculty/[id]/page.tsx");
  const studentAcademic = read("src/app/(protected)/academics/admin/students/[id]/academic/page.tsx");
  const facultyClassStudents = read("src/app/(protected)/faculty/class-students/page.tsx");
  const coordStudent = read("src/app/(protected)/coordinator/students/[id]/page.tsx");
  const importPage = read("src/app/(protected)/academics/admin/students/import/page.tsx");
  const studentsPage = read("src/app/(protected)/academics/admin/students/page.tsx");
  const facultyPage = read("src/app/(protected)/academics/admin/faculty/page.tsx");
  const adminDash = read("src/app/(protected)/academics/admin/page.tsx");
  const studentHome = read("src/app/(protected)/student/page.tsx");
  const facultyHome = read("src/app/(protected)/faculty/page.tsx");
  const mappingDialog = read("src/components/academic-mapping/mapping-create-dialog.tsx");
  const endBtn = read("src/components/academic-mapping/end-assignment-button.tsx");

  it("ACADEMIC-UX-01 Back button appears only on nested/detail pages", () => {
    expect(studentDetail).toContain("AcademicsDeskPageChrome");
    expect(studentDetail).toContain("AcademicBackLink");
    expect(studentDetail).toContain("Back to Students");
    expect(facultyDetail).toContain("AcademicsDeskPageChrome");
    expect(facultyDetail).toContain("AcademicBackLink");
    expect(facultyDetail).toContain("Back to Faculty");
    expect(studentAcademic).toContain("AcademicsDeskPageChrome");
    expect(studentAcademic).toContain("AcademicBackLink");
    expect(studentAcademic).toContain("Back to Student");
    expect(facultyClassStudents).toContain("AcademicsDeskPageChrome");
    expect(coordStudent).toContain("AcademicsDeskPageChrome");
    expect(coordStudent).toContain("AcademicBackLink");
    expect(coordStudent).toContain("Back to Students");
    expect(importPage).toContain("AcademicsDeskPageChrome");
    expect(importPage).not.toContain("AcademicBackLink");
    expect(adminDash).toContain("showBack={false}");
    expect(adminDash).not.toContain("AcademicBackLink");
    expect(studentsPage).not.toContain("AcademicBackLink");
    expect(facultyPage).not.toContain("AcademicBackLink");
    expect(people).not.toMatch(/<AcademicsDeskPageChrome[\s\S]*showBack/);
  });

  it("ACADEMIC-UX-02 Back button goes to correct Academic parent", () => {
    expect(studentDetail).toContain('/academics/admin/students');
    expect(facultyDetail).toContain('/academics/admin/faculty');
    expect(facultyClassStudents).toContain('/academics/faculty');
    expect(coordStudent).toContain('/academics/coordinator/enrolments');
    expect(backLink).toContain("ArrowLeft");
    expect(backLink).toContain('label = "Back"');
  });

  it("ACADEMIC-UX-03 Add form opens modal", () => {
    expect(people).toContain("AcademicDialog");
    expect(people).toContain('setMode("create")');
    expect(masters).toContain("AcademicDialog");
    expect(masters).toContain('setMode("create")');
    expect(mappingDialog).toContain("AcademicDialog");
    expect(mappingDialog).toContain("Add Assignment");
  });

  it("ACADEMIC-UX-04 Edit form opens modal", () => {
    expect(people).toContain('setMode("edit")');
    expect(masters).toContain('setMode("edit")');
    expect(people).toContain("Edit");
  });

  it("ACADEMIC-UX-05 Large modal respects viewport", () => {
    expect(dialog).toContain("AcademicsLargeModal");
    expect(dialog).toContain("94dvh");
    expect(dialog).toContain("96vw");
    expect(dialog).toContain("1120px");
    expect(dialog).toContain("overflow-y-auto");
    expect(dialog).toContain("scrollbar-hidden");
  });

  it("ACADEMIC-UX-06 Bulk upload appears on supported pages", () => {
    expect(people).toContain("Import Students");
    expect(people).toContain("Import Faculty");
    expect(people).toContain("/import");
    expect(masters).not.toContain("Bulk Upload");
    expect(masters).not.toContain("Import Students");
  });

  it("ACADEMIC-UX-07 Bulk selection works on supported tables", () => {
    expect(peopleTable).toContain('aria-label="Select all on this page"');
    expect(people).toContain("selected.length");
    expect(people).toContain("toggleOne");
  });

  it("ACADEMIC-UX-08 Bulk actions are permission-aware", () => {
    expect(people).toContain("setStudentStatusAction");
    expect(people).toContain("setFacultyStatusAction");
    expect(studentHome).not.toContain("Bulk Upload");
    expect(studentHome).not.toContain("Delete");
    expect(facultyHome).not.toContain("Bulk Upload");
  });

  it("ACADEMIC-UX-09 Delete requires confirmation", () => {
    expect(people).toContain("confirmDelete");
    expect(people).toContain("Deactivate ${kind === \"students\" ? \"student\" : \"faculty\"}?");
    expect(masters).toContain("title={`Review removal of ${recordName}`}");
    expect(masters).toContain("title={`Final confirmation: remove ${recordName}?`}");
    expect(masters).toContain("AcademicConfirmDialog");
    expect(endBtn).toContain("AcademicConfirmDialog");
    expect(endBtn).not.toContain("window.confirm");
  });

  it("ACADEMIC-UX-10 Delete uses safe archive/deactivate where required", () => {
    expect(people).toContain('value="INACTIVE"');
    expect(masters).toContain("ARCHIVED");
    expect(people).not.toContain("hardDelete");
    expect(people).not.toContain(".delete(");
  });

  it("ACADEMIC-UX-11 Actions column aligned right", () => {
    expect(globals).toContain("academic-col-actions");
    expect(globals).toContain("text-align: right");
    expect(peopleTable).toContain("academic-col-actions");
    expect(setupTable).toContain("academic-col-actions");
    expect(peopleTable).toContain("AcademicIconActions");
    expect(masters).toContain("AcademicIconActions");
  });

  it("ACADEMIC-UX-12 Admin sidebar labels are user friendly", () => {
    expect(adminLinks).toContain('label: "Setup"');
    expect(adminLinks).toContain('label: "Timetable"');
    // Standalone Assignments nav is hidden for client review; route/data preserved.
    expect(adminLinks).not.toContain('label: "Assignments"');
    expect(adminLinks).not.toContain('label: "Teaching Assignments"');
    expect(adminLinks).toContain('label: "Staff Invitations"');
    expect(adminLinks).toContain('label: "Placement Data"');
    expect(adminLinks).toContain('label: "Attendance"');
    // Delivery and Email Status are temporarily hidden from Admin sidebar for handover.
    expect(adminLinks).not.toContain('label: "Delivery"');
    expect(adminLinks).not.toContain('label: "Email Status"');
    expect(adminLinks).not.toContain('label: "Academic Masters"');
    expect(adminLinks).not.toContain('label: "Access Scope"');
  });

  it("ACADEMIC-UX-13 Coordinator sidebar labels are user friendly", () => {
    expect(roleLinks).toContain('label: "Students"');
    expect(roleLinks).toContain('label: "Timetable"');
    expect(roleLinks).toContain('label: "Attendance"');
    expect(roleLinks).not.toContain('label: "Enrolments"');
    expect(roleLinks).not.toContain('label: "Teaching Assignments"');
  });

  it("ACADEMIC-UX-14 Faculty sidebar labels are user friendly", () => {
    expect(roleLinks).toContain('label: "Timetable"');
    expect(roleLinks).toContain('label: "Attendance"');
    expect(roleLinks).toContain('label: "My Class Students"');
    expect(roleLinks).toContain('label: "My Mentees"');
    expect(roleLinks).toContain('label: "Profile"');
    expect(roleLinks).not.toContain('label: "Classes"');
  });

  it("ACADEMIC-UX-15 Student sidebar labels are user friendly", () => {
    expect(roleLinks).toContain('label: "Home"');
    expect(roleLinks).toContain('label: "Timetable"');
    expect(roleLinks).toContain('label: "Attendance"');
    expect(roleLinks).toContain('label: "Profile"');
  });

  it("ACADEMIC-UX-16 Visible sidebar scrollbar hidden", () => {
    expect(shell).toContain("AcademicsSidebarScrollRegion");
    expect(scroll).toContain("scrollbar-hidden");
    expect(globals).toContain("scrollbar-width: none");
    expect(globals).toContain("::-webkit-scrollbar");
  });

  it("ACADEMIC-UX-17 Main scroll remains functional", () => {
    expect(shell).toContain("issm-content scrollbar-hidden");
    expect(globals).toMatch(/\.scrollbar-hidden[\s\S]*scrollbar-width:\s*none/);
    expect(shell).not.toMatch(/issm-content[^"]*overflow-hidden/);
  });

  it("ACADEMIC-UX-18 Sidebar scroll position survives navigation", () => {
    expect(scroll).toContain("issm:academics:sidebar-scroll");
    expect(scroll).toContain("sessionStorage");
    expect(scroll).toContain("scrollTop");
  });

  it("ACADEMIC-UX-19 Active sidebar item remains visible", () => {
    expect(scroll).toContain('scrollIntoView({ block: "nearest"');
    expect(scroll).not.toContain('block: "start"');
  });

  it("ACADEMIC-UX-20 Student does not receive staff actions", () => {
    expect(studentHome).not.toContain("PeopleWorkspace");
    expect(studentHome).not.toContain("setStudentStatusAction");
    expect(roleLinks).not.toMatch(/studentNavLinks[\s\S]*Bulk Upload/);
  });

  it("ACADEMIC-UX-21 Faculty does not receive Admin actions", () => {
    expect(facultyHome).not.toContain("PeopleWorkspace");
    expect(facultyHome).not.toContain("AcademicWorkspace");
    expect(facultyClassStudents).not.toContain("Delete");
  });

  it("ACADEMIC-UX-22 Coordinator authorization remains unchanged", () => {
    const mappings = read("src/app/(protected)/coordinator/mappings/page.tsx");
    expect(mappings).toContain('guardRoleRoute(["FACULTY_COORDINATOR"])');
  });

  it("ACADEMIC-UX-23 Admin authorization remains unchanged", () => {
    expect(studentsPage).toContain('guardRoleRoute(["SUPER_ADMIN"])');
    expect(facultyPage).toContain('guardRoleRoute(["SUPER_ADMIN"])');
  });

  it("clears selection on pagination/filter changes", () => {
    expect(people).toContain("selectionScope");
    expect(people).toContain("selection.scope === selectionScope");
  });
});
