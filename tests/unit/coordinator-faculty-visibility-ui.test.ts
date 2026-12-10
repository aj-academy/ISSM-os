import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { coordinatorNavLinks } from "@/components/layout/app-nav-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Coordinator faculty visibility and Teaching Assignments clarity", () => {
  const nav = read("src/components/layout/app-nav-links.ts");
  const facultyPage = read("src/app/(protected)/coordinator/faculty/page.tsx");
  const directoryService = read(
    "src/server/services/academic-mapping/coordinator-faculty-directory.ts",
  );
  const workspace = read("src/components/academic-mapping/teaching-assignments-workspace.tsx");
  const dialog = read("src/components/academic-mapping/mapping-create-dialog.tsx");
  const mappings = read("src/app/(protected)/coordinator/mappings/page.tsx");
  const scheduling = read("src/app/(protected)/coordinator/scheduling/page.tsx");
  const schedulingView = read("src/components/academic-scheduling/academic-scheduling-page.tsx");
  const enrolments = read("src/app/(protected)/coordinator/enrolments/page.tsx");
  const timetablePage = read("src/app/(protected)/coordinator/timetable/page.tsx");

  it("exposes a Coordinator Faculty nav item to the scoped faculty page", () => {
    const facultyLink = coordinatorNavLinks.find((link) => link.key === "faculty");
    expect(facultyLink?.href).toBe("/academics/coordinator/faculty");
    expect(facultyLink?.label).toBe("Faculty");
    expect(facultyLink?.icon).toBe("UsersRound");
    expect(nav).toContain('/academics/coordinator/faculty');
    expect(facultyPage).toContain('guardRoleRoute(["FACULTY_COORDINATOR"])');
  });

  it("builds the faculty directory from existing mapping-manager services only", () => {
    expect(directoryService).toContain("listFacultyMappingOptions");
    expect(directoryService).toContain("listTeachingAssignments");
    expect(directoryService).toContain("requireMappingManager");
    expect(directoryService).not.toContain("createFacultyAssignment");
    expect(directoryService).not.toContain("endFacultyAssignment");
    expect(facultyPage).toContain("listCoordinatorFacultyDirectory");
    expect(facultyPage).toContain("Class Teacher changes remain Admin-only");
  });

  it("clarifies Coordinator Teaching Assignments copy and subject-faculty CTA", () => {
    expect(workspace).toContain(
      "Manage faculty assignments to subjects and classes within your assigned academic scope.",
    );
    expect(workspace).toContain("View only — Class Teacher is managed by Academics Admin");
    expect(workspace).toContain('primaryActionLabel={isCoordinator ? "Assign Subject Faculty"');
    expect(workspace).toContain("View only — Class Teacher is managed by Academics Admin");
    expect(workspace).not.toContain("Admin replaces via Setup / Add");
    expect(dialog).toContain("primaryActionLabel = \"Add Assignment\"");
    expect(dialog).toContain("{primaryActionLabel}");
    expect(schedulingView).toContain("canManageClassTeacher={canManageClassTeacher}");
    expect(mappings).toContain("Compatibility redirect");
    expect(scheduling).toContain('guardRoleRoute(["FACULTY_COORDINATOR"])');
  });

  it("keeps Admin dual-mode Add Assignment wording available", () => {
    expect(dialog).toContain("Add Assignment");
    expect(dialog).toContain("Assign subject faculty");
    expect(workspace).toContain("Manage Subject Faculty assignments for your campus.");
    expect(workspace).toContain("Replace via Add Assignment");
  });

  it("shows programme, batch, semester, and section on Coordinator students", () => {
    const enrolmentsDesk = read("src/components/academics/desk/coordinator-enrolments-desk.tsx");
    expect(enrolments).toContain("CoordinatorEnrolmentsDesk");
    expect(enrolmentsDesk).toContain("Programme / Batch / Semester / Section");
    expect(enrolmentsDesk).toContain("nameOf(row.semesters)");
    expect(enrolments).toContain("listScopedEnrolments");
  });

  it("clarifies Coordinator timetable uses teaching-assignment linkage without new rules", () => {
    expect(timetablePage).toContain("TimetableManagerWorkspace");
    expect(schedulingView).toContain("TimetableManagerWorkspace");
    expect(schedulingView).toContain(
      "Schedule periods for the selected class using active subject-faculty assignments",
    );
    const loader = read("src/server/services/academic-scheduling/load-workspace.ts");
    expect(loader).toContain("listTimetableAssignmentOptions");
    expect(loader).not.toContain("publishTimetable");
  });
});
