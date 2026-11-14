import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SETUP_NAV_TABS, ACADEMIC_TABS } from "@/types/academic-masters";
import { computeStudentProfileCompletion } from "@/lib/academic/student-profile-completion";
import { STUDENT_IMPORT_HEADERS } from "@/lib/imports/student-template-headers";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics client review refinement", () => {
  it("hides Batch from Setup nav while preserving batch in ACADEMIC_TABS", () => {
    expect(ACADEMIC_TABS).toContain("batches");
    expect(SETUP_NAV_TABS).not.toContain("batches");
    expect([...SETUP_NAV_TABS]).toEqual([
      "programmes",
      "academic-years",
      "semesters",
      "sections",
      "subjects",
      "specializations",
    ]);
    const workspace = read("src/components/academic/academic-workspace.tsx");
    expect(workspace).toContain("SETUP_NAV_TABS");
    expect(workspace).toContain("Academic Setup");
    const page = read("src/app/(protected)/academics/admin/academic/page.tsx");
    expect(page).toContain('rawTab === "batches"');
  });

  it("hides standalone Assignments nav but keeps pending-mappings route", () => {
    const links = read("src/lib/navigation/academics-admin-links.ts");
    expect(links).not.toContain('label: "Assignments"');
    expect(links).not.toContain("pending-mappings");
    const pending = read("src/app/(protected)/academics/admin/pending-mappings/page.tsx");
    expect(pending).toContain("Pending");
  });

  it("simplifies timetable create fields", () => {
    const form = read("src/components/timetable/timetable-form.tsx");
    expect(form).toContain("Academic Year");
    expect(form).toContain("Section");
    expect(form).toContain("Subject & Faculty");
    expect(form).not.toContain("Step 1 of 6");
    expect(form).toContain("Derived:");
  });

  it("provides student XLSX/CSV import template and required identity fields", () => {
    expect(STUDENT_IMPORT_HEADERS).toContain("register_number");
    expect(STUDENT_IMPORT_HEADERS).toContain("full_name");
    expect(STUDENT_IMPORT_HEADERS).toContain("official_email");
    const route = read("src/app/(protected)/academics/admin/students/import/template/route.ts");
    expect(route).toContain("ISSM_Student_Bulk_Import_Template.xlsx");
    const importUi = read("src/components/people/import-workspace.tsx");
    expect(importUi).toContain("Download Excel Template");
    expect(importUi).toContain("Upload → Validate → Preview → Confirm");
  });

  it("computes profile completion from real fields only", () => {
    const result = computeStudentProfileCompletion({
      fullName: "A",
      officialEmail: "a@example.com",
      registerNumber: "R1",
      mobile: null,
      documentCount: 0,
    });
    expect(result.percent).toBe(60);
    expect(result.missing).toContain("Mobile");
    expect(result.missing).toContain("Documents");
  });

  it("keeps student self-service contact update and admin Add Student", () => {
    const svc = read("src/server/services/student-management/students.ts");
    expect(svc).toContain("updateOwnStudentProfile");
    expect(svc).toContain("createStudent");
    const profilePage = read("src/app/(protected)/student/profile/page.tsx");
    expect(profilePage).toContain("StudentSelfProfileForm");
    expect(profilePage).toContain("Profile completion");
    const people = read("src/components/people/people-workspace.tsx");
    expect(people).toContain("Set Academic Placement");
  });

  it("exposes syllabus modal and keeps question bank schema-gated", () => {
    const workspace = read("src/components/academic/academic-workspace.tsx");
    expect(workspace).toContain("SubjectSyllabusModal");
    expect(workspace).not.toContain("Syllabus persistence requires a schema update");
    const assessments = read("src/components/academic-assessments/assessment-views.tsx");
    expect(assessments).toContain("AcademicQuestionBuilder");
    expect(read("src/server/services/academic-assessments/questions.ts")).toContain(
      "Assessment questions are not available on this database yet.",
    );
  });

  it("surfaces leave / non-teaching day language for coordinators", () => {
    const coord = read("src/components/attendance/coordinator-attendance-workspace.tsx");
    expect(coord).toContain("Leave &amp; Non-Teaching Days");
    expect(coord).toContain("Faculty Leave");
  });
});
