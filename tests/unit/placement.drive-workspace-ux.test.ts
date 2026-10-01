import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DRIVE_PRIMARY_WORKSPACES,
  drivePrimaryWorkspaceForTab,
} from "@/lib/placement/drive-workspace-nav";
import {
  countDriveRound,
  deriveDriveAttention,
  describeStudentJourney,
  matchesDriveStudentFilter,
  paginateDriveStudents,
  studentNextAction,
} from "@/lib/placement/drive-student-journey";
import { formatDriveHeaderInstant } from "@/lib/placement/institution-datetime";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";

function row(partial: Partial<PlacementStudentJourneyRow>): PlacementStudentJourneyRow {
  return {
    student_id: "s",
    full_name: "Priya",
    register_number: "R1",
    drive_id: "d",
    drive_code: "D",
    drive_title: "Drive",
    company_id: "c",
    company_name: "Co",
    eligibility: "ELIGIBLE",
    registration: "REGISTERED",
    attendance: "PRESENT",
    assessment: "NO_ASSESSMENT",
    selection_summary: null,
    final_selection: "NONE",
    offer_count: 0,
    offers: [],
    ...partial,
  };
}

describe("drive workspace primary navigation", () => {
  it("groups the ten routes into four workspaces", () => {
    expect(DRIVE_PRIMARY_WORKSPACES.map((item) => item.label)).toEqual([
      "Overview",
      "Students",
      "Hiring process",
      "Offers & joining",
    ]);
    expect(drivePrimaryWorkspaceForTab("attendance").key).toBe("students");
    expect(drivePrimaryWorkspaceForTab("interviews").key).toBe("hiring");
    expect(drivePrimaryWorkspaceForTab("joining").key).toBe("outcomes");
  });
});

describe("drive student journey filters", () => {
  it("keeps offers issued on published_at and treats not marked as distinct from absent", () => {
    const issued = row({
      offers: [
        {
          offer_id: "o",
          status: "ACCEPTED",
          published_at: "2026-09-01T00:00:00.000Z",
          offer_date: null,
          expected_joining_date: null,
          joining: {
            joining_id: "j",
            status: "JOINED",
            actual_joining_date: "2026-10-01",
            finalized_at: "2026-10-01T00:00:00.000Z",
          },
        },
      ],
    });
    const draft = row({
      offers: [
        {
          offer_id: "o2",
          status: "DRAFT",
          published_at: null,
          offer_date: null,
          expected_joining_date: null,
          joining: null,
        },
      ],
    });
    const unmarked = row({ attendance: "NONE" });
    expect(matchesDriveStudentFilter(issued, "OFFER_ISSUED")).toBe(true);
    expect(matchesDriveStudentFilter(draft, "OFFER_ISSUED")).toBe(false);
    expect(matchesDriveStudentFilter(issued, "JOINED")).toBe(true);
    expect(matchesDriveStudentFilter(unmarked, "PRESENT")).toBe(false);
    expect(matchesDriveStudentFilter(row({ attendance: "ABSENT" }), "PRESENT")).toBe(false);
  });

  it("paginates after filtering", () => {
    const rows = Array.from({ length: 21 }, (_, index) =>
      row({ student_id: String(index), full_name: `S${index}` }),
    );
    const page = paginateDriveStudents(rows, 2);
    expect(page.total).toBe(21);
    expect(page.pageCount).toBe(2);
    expect(page.items).toHaveLength(1);
  });
});

describe("admin drive journey presentation", () => {
  it("shows the round name with the decision and keeps not marked distinct from absent", () => {
    const present = describeStudentJourney(
      row({ attendance: "PRESENT", assessment: "QUALIFIED", final_selection: "SELECTED" }),
      {
        studentId: "s",
        stageId: "stage-1",
        stageName: "Technical Round",
        stageType: "TECHNICAL_ROUND",
        decision: "PROGRESSED",
        isFurthestConfiguredRound: true,
      },
    );
    expect(present.steps).toContain("Technical Round — Progressed");
    expect(present.steps).toContain("Present");
    expect(present.current).toBe("No offer yet");

    const unmarked = describeStudentJourney(row({ attendance: "NONE" }), null);
    const absent = describeStudentJourney(row({ attendance: "ABSENT" }), null);
    expect(unmarked.steps).toContain("Not marked");
    expect(absent.steps).toContain("Absent");
    expect(unmarked.steps).not.toContain("Absent");
  });

  it("points at the existing workspace and does not mark attendance by opening students", () => {
    const registered = row({ attendance: "NONE", assessment: "NO_ASSESSMENT", selection_summary: null });
    expect(
      studentNextAction(registered, { driveId: "d", driveStatus: "IN_PROGRESS", round: null })?.label,
    ).toBe("Mark attendance");
    expect(
      studentNextAction(registered, {
        driveId: "d",
        driveStatus: "REGISTRATION_CLOSED",
        round: null,
      })?.label,
    ).toBe("Start drive");
    expect(
      studentNextAction(registered, { driveId: "d", driveStatus: "OPEN", round: null }),
    ).toBeNull();
    expect(
      studentNextAction(row({ final_selection: "SELECTED" }), {
        driveId: "d",
        driveStatus: "OPEN",
        round: null,
      })?.label,
    ).toBe("Prepare offer");
  });

  it("lets later drive progress replace an early registration prompt", () => {
    const empty = {
      eligible: 2,
      registered: 1,
      present: 0,
      finalSelected: 0,
      offersIssued: 0,
      accepted: 0,
      joined: 0,
      awaitingJoining: 0,
    };
    expect(deriveDriveAttention("OPEN", empty)?.title).toBe("Review registrations");
    expect(deriveDriveAttention("DRAFT", empty)?.title).toBe("Configure eligibility");
    expect(
      deriveDriveAttention("OPEN", {
        ...empty,
        finalSelected: 1,
        offersIssued: 1,
        accepted: 1,
        joined: 1,
      })?.title,
    ).toBe("Review the drive");
    expect(deriveDriveAttention("OPEN", { ...empty, awaitingJoining: 2 })?.href).toBe("joining");
    expect(
      deriveDriveAttention("OPEN", { ...empty, finalSelected: 4, offersIssued: 1 })?.title,
    ).toBe("Selected students need offers");
  });

  it("counts a round only from candidates and decisions", () => {
    expect(
      countDriveRound({
        candidateStudentIds: ["a", "b", "c"],
        decisions: [
          { studentId: "a", decision: "PROGRESSED" },
          { studentId: "b", decision: "NOT_PROGRESSED" },
        ],
      }),
    ).toEqual({ students: 3, progressed: 1, notProgressed: 1, pending: 1 });
  });

  it("keeps Start drive behind the existing registration-closed transition", () => {
    const attendance = readFileSync(
      path.resolve(process.cwd(), "src/components/placement/attendance-workspace.tsx"),
      "utf8",
    );
    expect(attendance).toContain('status === "REGISTRATION_CLOSED"');
    expect(attendance).toContain("startPlacementDriveAction");
    expect(attendance).toContain('label="Start drive"');
    expect(attendance).not.toContain("startPlacementDrive(");
    const students = readFileSync(
      path.resolve(process.cwd(), "src/components/placement/drive-students-panel.tsx"),
      "utf8",
    );
    expect(students).not.toMatch(/P[1-9]|P1[0-2]|published_at|UUID/);
    const rounds = readFileSync(
      path.resolve(process.cwd(), "src/components/placement/selection-stage-workspace.tsx"),
      "utf8",
    );
    expect(rounds).not.toContain("Stage lifecycle");
    expect(rounds).not.toContain("Previous stage progressed");
    expect(rounds).not.toContain("Step {row.sequence_no}");
  });

  it("formats drive header instants without the host timezone", () => {
    expect(formatDriveHeaderInstant("2026-09-30T06:00:00.000Z", null)).toBe(
      "30 Sep 2026 • 6:00 AM",
    );
    expect(formatDriveHeaderInstant("2026-09-30T06:00:00.000Z", "UTC")).toBe(
      "30 Sep 2026 • 6:00 AM",
    );
    expect(formatDriveHeaderInstant(null, "UTC")).toBe("—");
  });
});
