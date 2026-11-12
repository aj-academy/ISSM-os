import { describe, expect, it } from "vitest";
import {
  prepareDriveStudentRosterPage,
  type DriveRosterProfile,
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
    registration: "NONE",
    attendance: "NONE",
    assessment: "NO_ASSESSMENT",
    selection_summary: null,
    final_selection: "NONE",
    offer_count: 0,
    offers: [],
    ...partial,
  };
}

describe("drive student roster page", () => {
  it("filters campus before paging and keeps an id tie-break", () => {
    const rows = [
      row({ student_id: "c", full_name: "Ada", register_number: "3" }),
      row({ student_id: "a", full_name: "Ada", register_number: "1" }),
      row({ student_id: "b", full_name: "Ada", register_number: "2" }),
      row({ student_id: "m", full_name: "Bea", register_number: "9" }),
    ];
    const profiles = new Map<string, DriveRosterProfile>([
      ["c", { campus: "ALU", year: "Second Year", specialization: "Finance" }],
      ["a", { campus: "ALU", year: "Second Year", specialization: "Finance" }],
      ["b", { campus: "MUST", year: "First Year", specialization: "Marketing" }],
      ["m", { campus: "ALU", year: "Second Year", specialization: "Finance" }],
    ]);
    const page = prepareDriveStudentRosterPage(rows, {
      profiles,
      filter: "ALL",
      search: "",
      campus: "ALU",
      specialization: "",
      sortKey: "full_name",
      sortDirection: "asc",
      page: 1,
      pageSize: 2,
    });
    expect(page.total).toBe(3);
    expect(page.items.map((item) => item.student_id)).toEqual(["a", "c"]);
    const next = prepareDriveStudentRosterPage(rows, {
      profiles,
      filter: "ALL",
      search: "",
      campus: "ALU",
      specialization: "",
      sortKey: "full_name",
      sortDirection: "asc",
      page: 2,
      pageSize: 2,
    });
    expect(next.items.map((item) => item.student_id)).toEqual(["m"]);
    expect(page.items.map((item) => item.student_id).some((id) => next.items.some((item) => item.student_id === id))).toBe(
      false,
    );
  });
});
