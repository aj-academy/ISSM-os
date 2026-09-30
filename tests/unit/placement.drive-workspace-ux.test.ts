import { describe, expect, it } from "vitest";
import {
  DRIVE_PRIMARY_WORKSPACES,
  drivePrimaryWorkspaceForTab,
} from "@/lib/placement/drive-workspace-nav";
import {
  matchesDriveStudentFilter,
  paginateDriveStudents,
} from "@/lib/placement/drive-student-journey";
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
