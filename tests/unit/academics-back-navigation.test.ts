import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  adminAssessmentsSubnav,
  adminMarksSubnav,
  coordinatorAssessmentsSubnav,
  coordinatorMarksSubnav,
  facultyAssessmentsSubnav,
  facultyMarksSubnav,
} from "@/lib/academics/role-desk-nav";
import { ACADEMICS_ADMIN_NAV_GROUP_ORDER } from "@/lib/navigation/academics-admin-links";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function walkPages(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walkPages(full, acc);
    else if (entry === "page.tsx") acc.push(full.replace(/\\/g, "/"));
  }
  return acc;
}

const ACADEMICS_PAGE_ROOTS = [
  "src/app/(protected)/academics",
  "src/app/(protected)/coordinator",
  "src/app/(protected)/faculty",
  "src/app/(protected)/student",
];

const LISTING_AND_TAB_PAGES = [
  "src/app/(protected)/academics/admin/page.tsx",
  "src/app/(protected)/academics/admin/academic/page.tsx",
  "src/app/(protected)/academics/admin/students/page.tsx",
  "src/app/(protected)/academics/admin/faculty/page.tsx",
  "src/app/(protected)/academics/admin/attendance/page.tsx",
  "src/app/(protected)/academics/admin/assessments/page.tsx",
  "src/app/(protected)/academics/admin/marks/page.tsx",
  "src/app/(protected)/academics/admin/documents/page.tsx",
  "src/app/(protected)/academics/admin/reports/page.tsx",
  "src/app/(protected)/academics/admin/timetable/page.tsx",
  "src/app/(protected)/coordinator/page.tsx",
  "src/app/(protected)/coordinator/enrolments/page.tsx",
  "src/app/(protected)/coordinator/faculty/page.tsx",
  "src/app/(protected)/coordinator/assessments/page.tsx",
  "src/app/(protected)/coordinator/marks/page.tsx",
  "src/app/(protected)/faculty/page.tsx",
  "src/app/(protected)/faculty/attendance/page.tsx",
  "src/app/(protected)/faculty/assessments/page.tsx",
  "src/app/(protected)/faculty/marks/page.tsx",
  "src/app/(protected)/student/page.tsx",
  "src/app/(protected)/student/assessments/page.tsx",
  "src/app/(protected)/student/results/page.tsx",
];

describe("Academics Back navigation audit", () => {
  const chrome = read("src/components/academics/desk/academics-desk-page-chrome.tsx");
  const setup = read("src/components/academic/academic-workspace.tsx");
  const people = read("src/components/people/people-workspace.tsx");
  const assessments = read("src/components/academic-assessments/assessment-views.tsx");
  const assessmentReports = read("src/components/academic-assessments/assessment-reports-workspace.tsx");
  const marksView = read("src/components/academic-marks/marks-workspace-view.tsx");
  const assessmentForm = read("src/components/academic-assessments/academic-assessment-form.tsx");

  it("hides desk Back by default and Academic Setup does not enable it", () => {
    expect(chrome).toContain("showBack = false");
    expect(chrome).not.toContain("showBack = true");
    expect(setup).toContain('title="Academic Setup"');
    expect(setup).toContain("showBack={false}");
    expect(setup).not.toMatch(/showBack(?![=}])/);
    expect(people).not.toContain("showBack");
    expect(people).toContain("AcademicsDeskPageChrome");
  });

  it("does not enable redundant desk Back on any Academics page or shared workspace", () => {
    const files = [
      ...ACADEMICS_PAGE_ROOTS.flatMap((root) =>
        walkPages(path.resolve(process.cwd(), root)).map((file) =>
          path.relative(process.cwd(), file).replace(/\\/g, "/"),
        ),
      ),
      "src/components/academic/academic-workspace.tsx",
      "src/components/people/people-workspace.tsx",
      "src/components/academic/academics-team-workspace.tsx",
      "src/components/academics/reports/academic-reports-hub.tsx",
      "src/components/academic/academics-admissions-handover-workspace.tsx",
    ];
    expect(files.length).toBeGreaterThan(80);
    for (const file of files) {
      const src = read(file);
      expect(src, file).not.toMatch(/showBack(?!\s*=\s*\{false\})/);
      expect(src, file).not.toContain("router.back(");
      expect(src, file).not.toContain("history.back(");
    }
  });

  it("keeps listing and tabbed pages free of AcademicBackLink", () => {
    for (const file of LISTING_AND_TAB_PAGES) {
      expect(read(file), file).not.toContain("AcademicBackLink");
    }
    expect(read("src/app/(protected)/academics/admin/students/page.tsx")).toContain("PeopleWorkspace");
    expect(read("src/app/(protected)/academics/admin/faculty/page.tsx")).toContain("PeopleWorkspace");
    expect(read("src/app/(protected)/academics/admin/academic/page.tsx")).toContain("AcademicWorkspace");
  });

  it("removes Back links that duplicate Assessments or Marks subnav", () => {
    expect(adminAssessmentsSubnav().some((item) => item.kind === "link" && item.label === "Assessments")).toBe(
      true,
    );
    expect(adminMarksSubnav().some((item) => item.kind === "link" && item.label === "Marks")).toBe(true);
    expect(coordinatorAssessmentsSubnav().some((item) => item.kind === "link" && item.label === "Assessments")).toBe(
      true,
    );
    expect(coordinatorMarksSubnav().some((item) => item.kind === "link" && item.label === "Marks")).toBe(true);
    expect(facultyAssessmentsSubnav().some((item) => item.kind === "link" && item.label === "Assessments")).toBe(
      true,
    );
    expect(facultyMarksSubnav().some((item) => item.kind === "link" && item.label === "Marks")).toBe(true);

    expect(assessments).not.toContain("AcademicBackLink");
    expect(assessments).not.toContain("Back to Assessments");
    expect(assessmentReports).not.toContain("AcademicBackLink");
    expect(assessmentReports).not.toContain("Back to Assessments");
    expect(marksView).not.toContain("AcademicBackLink");
    expect(marksView).not.toContain("Back to Marks");
    expect(assessmentForm).toContain("Cancel");
    expect(read("src/app/(protected)/academics/admin/assessments/new/page.tsx")).toContain(
      "adminAssessmentsSubnav",
    );
    expect(read("src/app/(protected)/academics/admin/marks/[assessmentId]/page.tsx")).toContain(
      "adminMarksSubnav",
    );
    expect(read("src/app/(protected)/faculty/marks/[assessmentId]/page.tsx")).not.toContain(
      "AcademicBackLink",
    );
    expect(read("src/app/(protected)/coordinator/marks/[assessmentId]/page.tsx")).not.toContain(
      "AcademicBackLink",
    );
  });

  it("retains parent returns on nested pages that have no sidebar or tab alternative", () => {
    expect(read("src/app/(protected)/academics/admin/students/[id]/page.tsx")).toContain(
      'label="Back to Students"',
    );
    expect(read("src/app/(protected)/academics/admin/faculty/[id]/page.tsx")).toContain(
      'label="Back to Faculty"',
    );
    expect(read("src/app/(protected)/academics/admin/students/[id]/academic/page.tsx")).toContain(
      'label="Back to Student"',
    );
    expect(read("src/app/(protected)/coordinator/students/[id]/page.tsx")).toContain(
      'label="Back to Students"',
    );
    expect(read("src/app/(protected)/faculty/attendance/session/[sessionId]/page.tsx")).toContain(
      'label="Back to Attendance"',
    );
    expect(read("src/components/academic-document-compliance/compliance-hub.tsx")).toContain(
      "Back to document requests",
    );
    expect(read("src/components/academic-document-compliance/compliance-hub.tsx")).toContain(
      "Back to Documents",
    );
    expect(read("src/app/(protected)/academics/admin/documents/page.tsx")).toContain(
      'parseComplianceHubTab(params, ACADEMIC_COMPLIANCE_HUB_TABS, "tracker")',
    );
    expect(read("src/app/(protected)/coordinator/documents/page.tsx")).toContain(
      'parseComplianceHubTab(params, allowedTabs, "tracker")',
    );
    expect(read("src/app/(protected)/coordinator/documents/page.tsx")).not.toContain(
      'parseComplianceHubTab(params, allowedTabs, "repository")',
    );
    expect(read("src/app/(protected)/faculty/interviews/[interviewId]/page.tsx")).toContain(
      "Back to Assigned Interviews",
    );
    expect(read("src/components/academic-marks/marks-hub-view.tsx")).toContain("Back to marks sheet");
  });

  it("preserves Academics Admin sidebar order and role route guards", () => {
    expect([...ACADEMICS_ADMIN_NAV_GROUP_ORDER]).toEqual([
      "Academic Setup",
      "Academics",
      "Access",
      "Placement",
      "System",
    ]);
    const adminLayout = read("src/app/(protected)/academics/admin/layout.tsx");
    expect(adminLayout).toContain('"MODULE_ADMIN"');
    expect(adminLayout).toContain('"SUPER_ADMIN"');
    expect(adminLayout).toContain('"GLOBAL_SUPER_ADMIN"');
    expect(adminLayout).toContain("guardRoleRoute");
    expect(read("src/app/(protected)/academics/admin/students/page.tsx")).toContain(
      'guardRoleRoute(["SUPER_ADMIN"])',
    );
    expect(read("src/app/(protected)/coordinator/page.tsx")).toContain(
      'guardRoleRoute(["FACULTY_COORDINATOR"])',
    );
    expect(read("src/app/(protected)/faculty/page.tsx")).toContain('guardRoleRoute(["FACULTY"])');
    expect(read("src/app/(protected)/student/page.tsx")).toContain('guardRoleRoute(["STUDENT"])');
    expect(read("src/app/(protected)/academics/admin/faculty/[id]/page.tsx")).toContain(
      "FacultyAssignmentsEditorTrigger",
    );
  });
});
