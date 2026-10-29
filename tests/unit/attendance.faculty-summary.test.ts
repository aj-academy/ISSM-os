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

  it("loads TWICE_DAILY class-teacher sessions in getFacultyOwnAttendanceSummary", () => {
    const workspace = readFileSync(
      path.resolve(process.cwd(), "src/server/services/attendance/faculty-workspace.ts"),
      "utf8",
    );
    const summary = workspace.slice(workspace.indexOf("export async function getFacultyOwnAttendanceSummary"));
    expect(summary).toContain('.eq("mode", "TWICE_DAILY")');
    expect(summary).toContain('.in("class_teacher_assignment_id", classTeacherAssignmentIds)');
    expect(summary).toContain("foldFacultyAttendanceSummaryRows");
    expect(summary).not.toContain("sessionsSubmitted: 0,\n      sessionsDraft: 0,\n      bySubject: [],\n    };\n  }\n  const { data, error } = await supabase");
    expect(summary).toContain("twiceDailyPromise");
  });
});

