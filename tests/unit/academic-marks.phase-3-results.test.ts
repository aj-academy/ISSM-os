import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatStudentResultDisplay,
  marksPhase3CopyIsAllowed,
  marksReportRowsToCsv,
  studentCanSeePublishedResult,
  summarizeMarksClass,
} from "@/lib/academic/marks-reports";
import { canLockMarks, canPublishMarks } from "@/lib/academic/marks-ui";
import { studentNavLinks, facultyNavLinks, coordinatorNavLinks } from "@/components/layout/app-nav-links";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import type { MarksReportSheetRow } from "@/lib/academic/marks-reports";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Academics Marks Phase 3 results + reports", () => {
  it("adds Student Results nav and routes without Marks Entry naming", () => {
    expect(studentNavLinks.find((l) => l.key === "results")?.href).toBe("/academics/student/results");
    expect(studentNavLinks.find((l) => l.key === "results")?.label).toBe("Results");
    expect(read("src/app/(protected)/student/results/page.tsx")).toContain("Results");
    expect(read("src/app/(protected)/student/results/page.tsx")).not.toMatch(/Marks Entry/i);
    expect(read("src/app/(protected)/student/results/[assessmentId]/page.tsx")).toContain(
      "STUDENT_RESULTS_PATH",
    );
  });

  it("creates Marks report routes for Admin, Coordinator, and Faculty", () => {
    for (const file of [
      "src/app/(protected)/academics/admin/marks/reports/page.tsx",
      "src/app/(protected)/coordinator/marks/reports/page.tsx",
      "src/app/(protected)/faculty/marks/reports/page.tsx",
    ]) {
      expect(read(file)).toContain("MarksReportsWorkspace");
    }
    expect(academicsAdminNavLinks.find((l) => l.key === "marks")).toBeTruthy();
    expect(coordinatorNavLinks.find((l) => l.key === "marks")).toBeTruthy();
    expect(facultyNavLinks.find((l) => l.key === "marks")).toBeTruthy();
  });

  it("keeps Student results published-only and excludes pass/fail vocabulary", () => {
    const service = read("src/server/services/academic-marks/service.ts");
    expect(service).toContain("listStudentPublishedResults");
    expect(service).toContain("academic_assessment_marks");
    expect(service).toContain("results_published_at");
    expect(studentCanSeePublishedResult(null)).toBe(false);
    expect(studentCanSeePublishedResult("2026-09-30T10:00:00Z")).toBe(true);
    expect(marksPhase3CopyIsAllowed("Published assessment results")).toBe(true);
    expect(marksPhase3CopyIsAllowed("Pass percentage and GPA")).toBe(false);
  });

  it("computes class summary excluding ABSENT/WITHHELD from numeric stats", () => {
    const summary = summarizeMarksClass([
      { entryStatus: "PRESENT", marksObtained: 80 },
      { entryStatus: "PRESENT", marksObtained: 60 },
      { entryStatus: "PRESENT", marksObtained: 40 },
      { entryStatus: "ABSENT", marksObtained: null },
      { entryStatus: "WITHHELD", marksObtained: null },
    ]);
    expect(summary.totalRoster).toBe(5);
    expect(summary.presentNumeric).toBe(3);
    expect(summary.absent).toBe(1);
    expect(summary.withheld).toBe(1);
    expect(summary.average).toBe(60);
    expect(summary.highest).toBe(80);
    expect(summary.lowest).toBe(40);
  });

  it("formats student display and CSV without private internals", () => {
    expect(formatStudentResultDisplay("PRESENT", 72.5, 100)).toBe("72.5 / 100");
    expect(formatStudentResultDisplay("ABSENT", null, 100)).toBe("Absent");
    expect(formatStudentResultDisplay("WITHHELD", null, 100)).toBe("Withheld");

    const rows: MarksReportSheetRow[] = [
      {
        assessmentId: "00000000-0000-4000-8000-000000000001",
        assessmentTitle: "Internal Test 1",
        assessmentType: "INTERNAL_TEST",
        subjectLabel: "Math",
        sectionLabel: "A",
        studentProfileId: "00000000-0000-4000-8000-000000000002",
        studentName: "Ada Lovelace",
        registerNumber: "REG-1",
        entryStatus: "PRESENT",
        marksObtained: 88,
        maximumMarks: 100,
        remarks: 'Good, "solid"',
        resultsPublishedAt: "2026-09-30T10:00:00Z",
      },
      {
        assessmentId: "00000000-0000-4000-8000-000000000001",
        assessmentTitle: "Internal Test 1",
        assessmentType: "INTERNAL_TEST",
        subjectLabel: "Math",
        sectionLabel: "A",
        studentProfileId: "00000000-0000-4000-8000-000000000003",
        studentName: "Alan Turing",
        registerNumber: "REG-2",
        entryStatus: "ABSENT",
        marksObtained: null,
        maximumMarks: 100,
        remarks: null,
        resultsPublishedAt: null,
      },
    ];
    const csv = marksReportRowsToCsv(rows);
    expect(csv).toContain("Assessment");
    expect(csv).toContain("Ada Lovelace");
    expect(csv).toContain("Absent");
    expect(csv).toContain('Good, ""solid""');
    expect(csv).not.toContain("student_profile_id");
    expect(csv).not.toContain("auth.uid");
  });

  it("preserves Phase 2 mutation role gates and RPC-only service writes", () => {
    expect(canLockMarks("FACULTY", "SUBMITTED")).toBe(false);
    expect(canPublishMarks("FACULTY_COORDINATOR", "LOCKED")).toBe(false);
    expect(canPublishMarks("ACADEMIC_ADMIN", "LOCKED")).toBe(true);
    const service = read("src/server/services/academic-marks/service.ts");
    expect(service).not.toMatch(/SERVICE_ROLE|createServiceRole|SUPABASE_SECRET/);
    expect(service).not.toMatch(/\.insert\(/);
    expect(service).not.toMatch(/\.update\(/);
    expect(service).not.toMatch(/\.delete\(/);
    expect(service).toContain(".rpc(");
  });

  it("does not add a migration in Phase 3", () => {
    const laterMarksMigrations = readdirSync(path.resolve(process.cwd(), "supabase/migrations"))
      .filter((name) => name.endsWith(".sql"))
      .filter(
        (name) =>
          name.slice(0, 14) > "20260930120000" &&
          /assessment_marks|academic.?marks|marks_/i.test(name),
      );
    expect(laterMarksMigrations).toEqual([]);
  });
});
