import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics user-friendly workflow UX", () => {
  it("task-first dashboards expose priority actions + role quick actions", () => {
    const admin = read("src/app/(protected)/academics/admin/page.tsx");
    const adminDesk = read("src/components/dashboard/admin-dashboard-desk.tsx");
    expect(admin).toContain("AdminDashboardDesk");
    expect(adminDesk).toContain('title="Priority actions"');
    expect(adminDesk).toContain('label="Add Student"');
    expect(adminDesk).toContain("DashboardMetricBars");
    expect(adminDesk).toContain('label="Marks"');

    const coordinator = read("src/app/(protected)/coordinator/page.tsx");
    expect(coordinator).toContain('title="Priority actions"');
    expect(coordinator).toContain('href="/academics/coordinator/attendance?tab=ops"');
    expect(coordinator).toContain('label="Review marks"');
    expect(coordinator).toContain("DashboardMetricBars");

    const faculty = read("src/app/(protected)/faculty/page.tsx");
    expect(faculty).toContain('title="Priority actions"');
    expect(faculty).toContain('label="Take Attendance"');
    expect(faculty).toContain('href="/academics/faculty/assessments/new"');
    expect(faculty).toContain('label="Enter Marks"');
    expect(faculty).toContain("DashboardMetricBars");

    const student = read("src/app/(protected)/student/page.tsx");
    expect(student).toContain('title="Quick links"');
    expect(student).toContain('label="Timetable"');
    expect(student).toContain('label="Results"');
    expect(student).toContain("DashboardMetricBars");
  });

  it("marks list surfaces workflow filters and status-aware primary actions", () => {
    const hub = read("src/components/academic-marks/marks-hub-view.tsx");
    expect(hub).toContain("Internal");
    expect(hub).toContain("PGPM");
    expect(hub).toContain("MBA");

    const marks = read("src/components/academic-marks/marks-list-view.tsx");
    expect(marks).toContain('"use client"');
    expect(marks).toContain("Draft → Submitted → Locked → Published");
    expect(marks).toContain('label: "Published"');
    expect(marks).toContain("primaryActionLabel");
    expect(marks).toContain("Enter marks");
    expect(marks).toContain("Review / lock");
    expect(marks).toContain("Open assessments");
  });

  it("faculty attendance reduces dead ends with empty CTAs and post-submit next actions", () => {
    const landing = read("src/components/attendance/faculty-attendance-landing.tsx");
    expect(landing).toContain('data-empty-state="no-classes"');
    expect(landing).toContain("View my timetable");
    expect(landing).toContain("orderedPeriodClasses");

    const marking = read("src/components/attendance/faculty-attendance-marking-workspace.tsx");
    expect(marking).toContain('data-success-state="attendance-submitted"');
    expect(marking).toContain("Next class");
  });

  it("empty states explain next steps for announcements, documents, and corrections", () => {
    const announcements = read("src/components/academic-announcements/announcements-workspace.tsx");
    expect(announcements).toContain("No academic announcements yet");
    expect(announcements).toContain("Save a draft above");
    expect(announcements).toContain('data-audience-scope="picker"');
    expect(announcements).not.toMatch(/Audience scope ID|placeholder=\"Programme \/ batch/);

    const documents = read("src/components/academic-documents/documents-workspace.tsx");
    expect(documents).toContain("No academic documents in your scope yet.");
    expect(documents).toContain('data-owner-mode="picker"');
    expect(documents).toContain("Select student or faculty");

    const docsWorkspace = read("src/server/services/academic-documents/workspace.ts");
    expect(docsWorkspace).toContain("ownerOptions");
    expect(docsWorkspace).toContain("loadOwnerOptions");

    const annWorkspace = read("src/server/services/academic-announcements/workspace.ts");
    expect(annWorkspace).toContain("scopeOptions");
    expect(annWorkspace).toContain("loadAnnouncementScopeOptions");

    const corrections = read(
      "src/components/attendance/coordinator-attendance-corrections-queue.tsx",
    );
    expect(corrections).toContain('data-empty-state="no-corrections"');
  });

  it("academic setup and mapping forms explain Programme→Section order without raw master IDs", () => {
    const academic = read("src/components/academic/academic-workspace.tsx");
    expect(academic).toContain(
      "Configure your programme structure from Academic Year through Subjects.",
    );
    const placement = read("src/components/academic-mapping/placement-form.tsx");
    expect(placement).toContain("Choose Programme first");
    expect(placement).toContain("CascadingSelect");
    const academicPage = read(
      "src/app/(protected)/academics/admin/students/[id]/academic/page.tsx",
    );
    expect(academicPage).toContain("Assign programme, batch, semester, and section below");
    expect(academicPage).not.toContain("using master IDs only");
  });

  it("does not change authz or introduce migrations in this UX pass", () => {
    const admin = read("src/app/(protected)/academics/admin/page.tsx");
    expect(admin).toContain('guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"])');
    const faculty = read("src/app/(protected)/faculty/page.tsx");
    expect(faculty).toContain('guardRoleRoute(["FACULTY"])');
    const student = read("src/app/(protected)/student/page.tsx");
    expect(student).toContain('guardRoleRoute(["STUDENT"])');
  });

  it("disambiguates attendance entry↔session embeds for student percentage queries", () => {
    const calculation = read("src/server/services/attendance/calculation.ts");
    expect(calculation).toContain("academic_attendance_sessions!attendance_session_id!inner(");
    expect(calculation).toContain('.from("academic_attendance_entries")');
    expect(calculation).not.toContain("academic_attendance_entries!attendance_session_id(");
    expect(calculation).not.toMatch(/academic_attendance_sessions!inner\(/);
    const sessionPage = read("src/app/(protected)/faculty/attendance/session/[sessionId]/page.tsx");
    expect(sessionPage).toContain("workspace?.allowCorrections");
    const studentAttendance = read("src/app/(protected)/student/attendance/page.tsx");
    expect(studentAttendance).toContain("Promise.allSettled");
  });
});
