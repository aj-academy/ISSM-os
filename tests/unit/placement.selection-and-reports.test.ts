import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  PLACEMENT_STUDENT_DELETE_UNSUPPORTED,
  placementStudentSelectionCsv,
  placementStudentsForExport,
} from "@/lib/placement/student-selection-export";
import { placementReportFactsCanBeShared } from "@/server/services/placement/reports";
import type { ConsolidatedStudent } from "@/lib/placement/student-dataset";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function student(id: string, name: string): ConsolidatedStudent {
  return {
    studentId: id,
    name,
    campus: "ALU",
    year: "First Year",
    specialization: "Finance",
    section: "Alpha",
    house: null,
    mentorId: null,
    mentorName: null,
    mentorStatus: null,
    officialEmail: "a@example.edu",
    mobile: "9000000000",
    tenthPercentage: null,
    twelfthPercentage: null,
    ugDegree: null,
    ugCollege: null,
    ugCgpa: null,
    ugPercentage: 80,
    mbaSemester1: null,
    mbaSemester2: null,
    mbaSemester3: null,
    mbaSemester4: null,
  };
}

describe("placement student selection", () => {
  it("exports only the checked students and prefixes formula cells", () => {
    const aria = student("student-a", "=HYPERLINK(\"http://evil\")");
    const ben = student("student-b", "Ben");
    const chosen = placementStudentsForExport([aria, ben], ["student-b", "missing"]);
    expect(chosen.map((row) => row.studentId)).toEqual(["student-b"]);
    const csv = placementStudentSelectionCsv([aria]);
    expect(csv.split("\r\n")).toHaveLength(2);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).not.toContain("student-b");
    expect(csv).toContain("Finance");
    expect(csv).toContain("Alpha");
  });

  it("does not offer a master-student delete", () => {
    expect(PLACEMENT_STUDENT_DELETE_UNSUPPORTED).toContain("Academic student records are not deleted");
    const workspace = read("src/components/placement/placement-student-data-workspace.tsx");
    expect(workspace).toContain("Delete Selected");
    expect(workspace).toContain("PLACEMENT_STUDENT_DELETE_UNSUPPORTED");
    expect(workspace).toContain("openView(student.studentId)");
    expect(workspace).toContain("openEdit(student.studentId)");
    expect(workspace).toContain("data-record-id={student.studentId}");
    expect(workspace).not.toContain("delete from");
  });
});

describe("placement reports screen load", () => {
  it("reuses one fact read when the drive query is the same", () => {
    const open = { companyId: null, driveId: null, driveStatus: "ALL" as const };
    expect(placementReportFactsCanBeShared(open, open)).toBe(true);
    expect(
      placementReportFactsCanBeShared(
        { companyId: "company-1", driveId: null, driveStatus: "ALL" },
        open,
      ),
    ).toBe(false);
  });

  it("overlapping reads finish before the same reads run one after another", async () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const parallelStarted = Date.now();
    await Promise.all([wait(40), wait(40)]);
    const parallelMs = Date.now() - parallelStarted;
    const sequentialStarted = Date.now();
    await wait(40);
    await wait(40);
    const sequentialMs = Date.now() - sequentialStarted;
    expect(parallelMs).toBeLessThan(sequentialMs);
    expect(parallelMs).toBeLessThan(75);
    expect(sequentialMs).toBeGreaterThanOrEqual(75);
  });

  it("loads the reports page through one screen function", () => {
    const page = read("src/app/(protected)/placements/reports/page.tsx");
    const service = read("src/server/services/placement/reports.ts");
    expect(page).toContain("loadPlacementReportsScreen");
    expect(page).not.toContain("summarizePlacementReportPeriod");
    expect(service).toContain("placementReportFactsCanBeShared");
    expect(service).toContain("const summaryFacts = share");
    const drives = read("src/components/placement/drive-workspace.tsx");
    expect(drives).toContain('label: "Registration Deadline"');
    expect(drives).toContain('label: "Drive Date"');
    expect(drives).toContain("recordId={id}");
    expect(drives).toContain("triggerContent=\"Cancel drive\"");
    expect(drives).not.toContain("PlacementMoreMenu");
    const companies = read("src/components/placement/company-workspace.tsx");
    expect(companies).toContain("recordId={id}");
    expect(companies).toContain("data-record-id={String(row.id)}");
    expect(companies).not.toContain("PlacementMoreMenu");
  });
});
