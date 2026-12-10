import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics action column large modals", () => {
  const dialog = read("src/components/academic/academic-dialog.tsx");
  const confirm = read("src/components/academic/academic-confirm-dialog.tsx");
  const guard = read("src/components/academic/use-unsaved-changes-guard.ts");
  const people = read("src/components/people/people-workspace.tsx");
  const peopleTable = read("src/components/academics/desk/people-desk-data-table.tsx");
  const assessments = read("src/components/academic-assessments/assessment-table.tsx");
  const assessmentActions = read("src/components/academic-assessments/assessment-table-actions.tsx");
  const marks = read("src/components/academic-marks/marks-list-view.tsx");
  const docs = read("src/components/academic-documents/documents-workspace.tsx");
  const announcements = read("src/components/academic-announcements/announcements-workspace.tsx");
  const endBtn = read("src/components/academic-mapping/end-assignment-button.tsx");
  const placement = read("src/components/academic/placement-academic-readiness-table.tsx");
  const studentResults = read("src/components/academic-marks/student-results-views.tsx");
  const loadActions = read("src/server/actions/academic-action-modals.ts");

  it("shared shell exposes AcademicsLargeModal workspace size with lucide Close", () => {
    expect(dialog).toContain("AcademicsLargeModal");
    expect(dialog).toContain('?? "workspace"');
    expect(dialog).toContain("96vw");
    expect(dialog).toContain("94dvh");
    expect(dialog).toContain('aria-label="Close"');
    expect(dialog).toContain('from "lucide-react"');
    expect(dialog).toContain("beforeClose");
    expect(dialog).toContain('aria-modal="true"');
    expect(dialog).toContain("Retry");
  });

  it("confirm and discard dialogs share the Academics shell", () => {
    expect(confirm).toContain("AcademicConfirmDialog");
    expect(confirm).toContain("AcademicDiscardChangesDialog");
    expect(confirm).toContain("Discard unsaved changes?");
    expect(confirm).toContain("Keep Editing");
    expect(guard).toContain("useUnsavedChangesGuard");
    expect(guard).toContain("beforeClose");
  });

  it("people Actions open modals instead of AcademicIconLink navigation", () => {
    expect(people).toContain("StudentProfileActionModal");
    expect(people).toContain("FacultyProfileActionModal");
    expect(people).toContain("StudentAcademicActionModal");
    expect(peopleTable).toContain('data-action="VIEW"');
    expect(people).not.toMatch(/AcademicIconLink/);
    expect(peopleTable).not.toMatch(/AcademicIconLink/);
    expect(people).toContain('size="workspace"');
  });

  it("assessment and marks Action columns open large modals", () => {
    expect(assessments).toContain("AssessmentTableRowActions");
    expect(assessments).not.toMatch(/AcademicIconLink/);
    expect(assessmentActions).toContain("AcademicsLargeModal");
    expect(assessmentActions).toContain("suppressUrlSync");
    expect(marks).toContain("AcademicsLargeModal");
    expect(marks).toContain("MarksWorkspaceView");
    expect(marks).toContain("loadMarksWorkspaceModalAction");
    expect(marks).not.toMatch(/AcademicIconLink/);
  });

  it("documents announcements mapping placement student results use modal confirms", () => {
    expect(docs).toContain("AcademicsLargeModal");
    expect(docs).toContain("AcademicConfirmDialog");
    expect(announcements).toContain("AcademicsLargeModal");
    expect(announcements).toContain("AcademicConfirmDialog");
    expect(endBtn).toContain("AcademicConfirmDialog");
    expect(endBtn).not.toContain("window.confirm");
    expect(placement).toContain("StudentAcademicActionModal");
    expect(studentResults).toContain("AcademicsLargeModal");
    expect(studentResults).not.toMatch(/AcademicIconLink/);
  });

  it("lazy modal loaders live in server actions without schema changes", () => {
    expect(loadActions).toContain('"use server"');
    expect(loadActions).toContain("loadStudentProfileModalAction");
    expect(loadActions).toContain("loadMarksWorkspaceModalAction");
    expect(loadActions).toContain("Unable to load this record.");
  });
});
