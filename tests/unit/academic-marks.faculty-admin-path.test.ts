import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMIN_MARKS_PATH,
  FACULTY_MARKS_PATH,
  canLockMarks,
  canPublishMarks,
  marksListDisplayLabel,
  marksListDisplayStatus,
  marksPublishedLabel,
} from "@/lib/academic/marks-ui";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Faculty → Admin marks path (mocked / source contracts)", () => {
  it("lets Academic Admin (MODULE_ADMIN) reach marks and assessments routes", () => {
    for (const file of [
      "src/app/(protected)/academics/admin/marks/page.tsx",
      "src/app/(protected)/academics/admin/marks/[assessmentId]/page.tsx",
      "src/app/(protected)/academics/admin/marks/reports/page.tsx",
      "src/app/(protected)/academics/admin/assessments/page.tsx",
    ]) {
      const source = read(file);
      expect(source).toContain("MODULE_ADMIN");
      expect(source).toContain("SUPER_ADMIN");
      expect(source).toContain("GLOBAL_SUPER_ADMIN");
    }
  });

  it("keeps faculty and admin marks hubs on distinct paths", () => {
    expect(FACULTY_MARKS_PATH).toBe("/academics/faculty/marks");
    expect(ADMIN_MARKS_PATH).toBe("/academics/admin/marks");
    expect(read("src/app/(protected)/faculty/marks/page.tsx")).toMatch(/FACULTY/);
    expect(read("src/app/(protected)/academics/admin/marks/page.tsx")).toContain("ACADEMIC_ADMIN");
  });

  it("surfaces identity fields and submission workflow on the marks service", () => {
    const service = read("src/server/services/academic-marks/service.ts");
    expect(service).toContain("register_number");
    expect(service).toContain("full_name");
    expect(service).toContain("institution_id");
    expect(service).toContain(".eq(\"institution_id\"");
    expect(service).toContain("semesters(name)");
    expect(service).not.toMatch(/semesters\([^)]*\bcode\b/);
    expect(service).toMatch(/SUBMITTED|submit/i);
  });

  it("maps workflow display states without inventing statuses", () => {
    expect(marksListDisplayStatus(null)).toBe("NOT_STARTED");
    expect(marksListDisplayStatus("DRAFT")).toBe("DRAFT");
    expect(marksListDisplayStatus("SUBMITTED")).toBe("SUBMITTED");
    expect(marksListDisplayStatus("LOCKED")).toBe("LOCKED");
    expect(marksListDisplayLabel("NOT_STARTED")).toBe("Not started");
    expect(marksPublishedLabel(null)).toBe("Not published");
    expect(marksPublishedLabel("2026-11-12T10:00:00Z")).toBe("Published");
  });

  it("restricts lock/publish to admin-capable roles and workflow states", () => {
    expect(canLockMarks("ACADEMIC_ADMIN", "SUBMITTED")).toBe(true);
    expect(canPublishMarks("ACADEMIC_ADMIN", "LOCKED")).toBe(true);
    expect(canLockMarks("FACULTY", "SUBMITTED")).toBe(false);
    expect(canPublishMarks("FACULTY", "LOCKED")).toBe(false);
    expect(canLockMarks("ACADEMIC_ADMIN", "DRAFT")).toBe(false);
    expect(canPublishMarks("ACADEMIC_ADMIN", "SUBMITTED")).toBe(false);
  });

  it("Assessment Center chrome links Academic Admin into Marks", () => {
    const views = read("src/components/academic-assessments/assessment-views.tsx");
    const center = read(
      "src/components/academic-assessments/academic-assessment-center-workspace.tsx",
    );
    expect(views).toContain('data-assessment-center="academic"');
    expect(views).toContain("AcademicAssessmentCenterWorkspace");
    expect(center).toContain("Assessment library");
    expect(views).toContain("/academics/admin/marks");
    expect(views).toContain("data-nav=\"assessment-marks\"");
  });
});
