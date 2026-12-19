import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics E2 table UX closure", () => {
  const masters = read("src/components/academic/academic-workspace.tsx");
  const setupTable = read("src/components/academics/desk/setup-desk-data-table.tsx");
  const assessments = read("src/components/academic-assessments/assessment-views.tsx");
  const assessmentReports = read("src/components/academic-assessments/assessment-reports-workspace.tsx");
  const studentAssessments = read("src/components/academic-assessments/student-assessment-views.tsx");
  const marksList = read("src/components/academic-marks/marks-list-view.tsx");
  const attendanceReports = read("src/components/attendance/attendance-reports-workspace.tsx");
  const attendanceDeskTables = read("src/components/attendance/attendance-desk-data-tables.tsx");
  const facultyMarking = read("src/components/attendance/faculty-attendance-marking-workspace.tsx");

  it("classifies academic master tabs and converts growing lists", () => {
    expect(masters).toContain("SetupDeskDataTable");
    expect(masters).toContain('"academic-years"');
    expect(masters).toContain('"sections"');
    expect(masters).toContain('"subjects"');
    expect(masters).toContain('"specializations"');
    expect(setupTable).toContain("IssmDataTable");
    expect(setupTable).toContain('mode="server"');
    expect(masters).toContain("AcademicsDeskFilterBar");
    expect(masters).not.toContain("AcademicPagination");
  });

  it("staff assessment management lists use DataTablePagination", () => {
    const assessmentCenter = read(
      "src/components/academic-assessments/academic-assessment-center-workspace.tsx",
    );
    expect(assessments).toContain("AcademicAssessmentCenterWorkspace");
    expect(assessments).not.toContain("AcademicPagination");
    expect(assessmentCenter).toContain("IssmDataTable");
    expect(assessmentCenter).not.toContain("AcademicPagination");
    expect(assessmentReports).toContain("DataTablePagination");
    expect(assessmentReports).toContain("onPageChange={softReportPage}");
    expect(assessmentReports).toContain("assessmentReportHref");
  });

  it("attendance reports convert without touching marking UI", () => {
    expect(attendanceReports).toContain("AttendanceReportRowsDeskTable");
    expect(attendanceDeskTables).toContain("IssmDataTable");
    expect(attendanceReports).not.toContain("AcademicPagination");
    expect(facultyMarking).not.toContain("DataTablePagination");
    expect(facultyMarking).not.toContain("AcademicPagination");
  });

  it("student assessments and marks entry stay P3 (no desk pagination)", () => {
    expect(studentAssessments).not.toContain("AcademicPagination");
    expect(studentAssessments).not.toContain("DataTablePagination");
    expect(marksList).not.toContain("AcademicPagination");
    expect(marksList).not.toContain("DataTablePagination");
  });

  it("remaining AcademicPagination consumers are outside Academics E2 scope", () => {
    // Users / Access and Masters now use IssmDataTable; keep pagination helper available elsewhere.
    expect(read("src/components/super-admin/users-workspace.tsx")).toContain("IssmDataTable");
    expect(read("src/components/super-admin/users-workspace.tsx")).not.toContain("AcademicPagination");
    expect(read("src/components/super-admin/module-access-workspace.tsx")).toContain("AcademicPagination");
    expect(read("src/components/academic/academic-pagination.tsx")).toContain("AcademicPagination");
    expect(setupTable).toContain("IssmDataTable");
  });
});
