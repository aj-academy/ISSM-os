import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { foldFacultyAttendanceSummaryRows } from "@/lib/attendance/faculty-summary";

describe("faculty attendance landing summary", () => {
  it("counts submitted TWICE_DAILY class-teacher sessions without subject assignments", () => {
    const totals = foldFacultyAttendanceSummaryRows([
      {
        id: "morning",
        status: "SUBMITTED",
        conduct_status: "CONDUCTED",
        class_teacher_assignment_id: "ct-1",
        faculty_assignment_id: null,
        subject_id: null,
        section_id: "sec-1",
        mode: "TWICE_DAILY",
        sections: { name: "A" },
      },
      {
        id: "afternoon",
        status: "SUBMITTED",
        conduct_status: "CONDUCTED",
        class_teacher_assignment_id: "ct-1",
        faculty_assignment_id: null,
        subject_id: null,
        section_id: "sec-1",
        mode: "TWICE_DAILY",
        sections: { name: "A" },
      },
    ]);
    expect(totals.sessionsConducted).toBe(2);
    expect(totals.sessionsSubmitted).toBe(2);
    expect(totals.sessionsDraft).toBe(0);
    expect(totals.bySubject).toEqual([
      { subjectName: "Class Teacher", sectionLabel: "A", conducted: 2, submitted: 2 },
    ]);
  });

  it("keeps PERIOD_WISE subject sessions separate from class-teacher totals", () => {
    const totals = foldFacultyAttendanceSummaryRows([
      {
        id: "period",
        status: "SUBMITTED",
        conduct_status: "CONDUCTED",
        faculty_assignment_id: "fa-1",
        class_teacher_assignment_id: null,
        subject_id: "sub-1",
        section_id: "sec-1",
        mode: "PERIOD_WISE",
        subjects: { name: "Math" },
        sections: { name: "A" },
      },
      {
        id: "morning",
        status: "DRAFT",
        conduct_status: "CONDUCTED",
        class_teacher_assignment_id: "ct-1",
        faculty_assignment_id: null,
        subject_id: null,
        section_id: "sec-1",
        mode: "TWICE_DAILY",
        sections: { name: "A" },
      },
    ]);
    expect(totals.sessionsConducted).toBe(2);
    expect(totals.sessionsSubmitted).toBe(1);
    expect(totals.sessionsDraft).toBe(1);
    expect(totals.bySubject).toHaveLength(2);
  });

  it("loads PERIOD_WISE teaching sessions only in getFacultyOwnAttendanceSummary", () => {
    const workspace = readFileSync(
      path.resolve(process.cwd(), "src/server/services/attendance/faculty-workspace.ts"),
      "utf8",
    );
    expect(workspace).toContain("export async function listFacultyPeriodOccurrencesInRange");
    const summary = workspace.slice(workspace.indexOf("export async function getFacultyOwnAttendanceSummary"));
    expect(summary).toContain('.eq("mode", "PERIOD_WISE")');
    expect(summary).toContain("foldFacultyAttendanceSummaryRows");
    expect(summary).not.toContain("twiceDailyPromise");
    expect(summary).not.toContain('.in("class_teacher_assignment_id", classTeacherAssignmentIds)');
  });
});
