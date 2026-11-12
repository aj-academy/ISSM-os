import { describe, expect, it } from "vitest";
import { parseAttendanceRosterQuery } from "@/lib/placement/attendance-query";

describe("placement attendance roster query", () => {
  it("defaults to 25 rows and the full roster", () => {
    const query = parseAttendanceRosterQuery({ driveId: "drive-1" });
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(25);
    expect(query.filter).toBe("ALL");
    expect(query.search).toBe("");
    expect(query.driveId).toBe("drive-1");
  });

  it("keeps an allowed page size and attendance filter", () => {
    const query = parseAttendanceRosterQuery({
      page: "2",
      pageSize: "50",
      search: " ravi ",
      filter: "UNMARKED",
      driveId: "drive-1",
    });
    expect(query).toMatchObject({
      page: 2,
      pageSize: 50,
      search: "ravi",
      filter: "UNMARKED",
      driveId: "drive-1",
    });
  });

  it("rejects a page size outside the shared control", () => {
    const query = parseAttendanceRosterQuery({ pageSize: "15", driveId: "drive-1" });
    expect(query.pageSize).toBe(25);
  });
});
