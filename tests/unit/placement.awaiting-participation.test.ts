import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  consolidatedDriveRosterRow,
  driveRosterSource,
  driveRosterStatus,
  matchesDriveStudentFilter,
  candidateOnlyJourneyRow,
} from "@/lib/placement/drive-student-journey";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";

function row(
  studentId: string,
  name: string,
  patch: Partial<PlacementStudentJourneyRow> = {},
): PlacementStudentJourneyRow {
  return {
    ...candidateOnlyJourneyRow({
      studentId,
      fullName: name,
      registerNumber: studentId,
      driveId: "drive",
      driveCode: "DRV-0001",
      driveTitle: "Financial Analyst",
      companyId: "company",
      companyName: "Example Company",
    }),
    ...patch,
  };
}

const marks = {
  eligibleIds: new Set(["qual", "both"]),
  manualIds: new Set(["manual", "both", "demo"]),
};

describe("consolidated drive roster", () => {
  it("keeps an empty drive empty", () => {
    expect(consolidatedDriveRosterRow(row("x", "X", { eligibility: "NOT_ELIGIBLE" }), new Set())).toBe(false);
  });

  it("shows one manual candidate as Candidate", () => {
    const student = row("demo", "Manual Candidate");
    expect(consolidatedDriveRosterRow(student, new Set(["demo"]))).toBe(true);
    expect(driveRosterStatus(student)).toBe("Candidate");
    expect(driveRosterSource("demo", marks, "NONE")).toBe("Manual Selection");
  });

  it("dedupes qualification and manual membership onto one source", () => {
    const student = row("both", "Shared Student");
    expect(driveRosterSource("both", marks, "NONE")).toBe("Qualification");
    expect(driveRosterStatus(student)).toBe("Candidate");
  });

  it("keeps participation, attendance, and selection as separate statuses", () => {
    expect(driveRosterStatus(row("a", "A", { registration: "REGISTERED" }))).toBe("Participating");
    expect(driveRosterStatus(row("a", "A", { registration: "REGISTERED", attendance: "PRESENT" }))).toBe("Present");
    expect(driveRosterStatus(row("b", "B", { registration: "REGISTERED", attendance: "ABSENT" }))).toBe("Absent");
    expect(
      driveRosterStatus(row("a", "A", { registration: "REGISTERED", attendance: "PRESENT", final_selection: "SELECTED" })),
    ).toBe("Selected");
  });

  it("labels an open applicant who is outside the candidate pool", () => {
    const student = row("open", "Open Student", { registration: "REGISTERED", eligibility: "NONE" });
    expect(driveRosterSource("open", { eligibleIds: new Set(), manualIds: new Set() }, "REGISTERED")).toBe(
      "Open Application",
    );
    expect(consolidatedDriveRosterRow(student, new Set())).toBe(true);
    expect(driveRosterStatus(student)).toBe("Participating");
  });

  it("filters the operational statuses without collapsing them", () => {
    const candidate = row("c", "C");
    const participating = row("p", "P", { registration: "REGISTERED" });
    const absent = row("b", "B", { registration: "REGISTERED", attendance: "ABSENT" });
    expect(matchesDriveStudentFilter(candidate, "ELIGIBLE")).toBe(true);
    expect(matchesDriveStudentFilter(participating, "ELIGIBLE")).toBe(false);
    expect(matchesDriveStudentFilter(participating, "REGISTERED")).toBe(true);
    expect(matchesDriveStudentFilter(absent, "REGISTERED")).toBe(false);
    expect(matchesDriveStudentFilter(absent, "ABSENT")).toBe(true);
    expect(matchesDriveStudentFilter(absent, "PRESENT")).toBe(false);
  });

  it("renders the roster in the students table and does not auto-create records", () => {
    const panel = readFileSync(
      path.resolve(process.cwd(), "src/components/placement/drive-students-panel.tsx"),
      "utf8",
    );
    const page = readFileSync(
      path.resolve(process.cwd(), "src/app/(protected)/placements/drives/[driveId]/registrations/page.tsx"),
      "utf8",
    );
    const pool = readFileSync(
      path.resolve(process.cwd(), "src/components/placement/qualification-candidate-pool.tsx"),
      "utf8",
    );
    expect(panel).toContain("Mark Participating");
    expect(panel).toContain("Mark Attendance");
    expect(panel).toContain("No students added to this drive yet.");
    expect(panel).not.toContain("Awaiting Participation");
    expect(page).toContain("poolIds.size");
    expect(page).not.toContain("placement_registrations");
    expect(pool).not.toContain("not found|already in the candidate pool");
    expect(pool).toContain("already in the candidate pool");
  });
});
