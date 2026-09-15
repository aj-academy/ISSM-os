import { describe, expect, it } from "vitest";
import {
  findPublishConflicts,
  findRescheduleConflicts,
  hasFuturePublishedTimetable,
  scheduleWithinAssignmentPeriod,
  type ConflictEntry,
} from "@/lib/timetable/conflicts";
import { resolveEffectiveOccurrences } from "@/lib/timetable/resolve";

const sectionA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01";
const sectionB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01";
const facultyA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02";
const facultyB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02";

function weekly(overrides: Partial<ConflictEntry> = {}): ConflictEntry {
  return {
    id: "entry-1",
    facultyAssignmentId: "asg-1",
    facultyProfileId: facultyA,
    sectionId: sectionA,
    scheduleType: "WEEKLY",
    dayOfWeek: 1,
    specificDate: null,
    effectiveFrom: "2026-07-01",
    effectiveTo: "2026-11-30",
    startTime: "10:00",
    endTime: "11:00",
    room: "TEST_ROOM_1",
    status: "PUBLISHED",
    ...overrides,
  };
}

describe("timetable conflict engine", () => {
  it("TT-CONFLICT-01 blocks same section overlapping published class", () => {
    const conflicts = findPublishConflicts(
      weekly({ id: "new", facultyProfileId: facultyB, room: null }),
      [weekly()],
      [],
    );
    expect(conflicts.some((row) => row.kind === "SECTION")).toBe(true);
  });

  it("TT-CONFLICT-02 blocks same faculty overlapping published class", () => {
    const conflicts = findPublishConflicts(
      weekly({ id: "new", sectionId: sectionB, room: null }),
      [weekly()],
      [],
    );
    expect(conflicts.some((row) => row.kind === "FACULTY")).toBe(true);
  });

  it("TT-CONFLICT-03 blocks same room overlapping published class when room supplied", () => {
    const conflicts = findPublishConflicts(
      weekly({ id: "new", facultyProfileId: facultyB, sectionId: sectionB, room: "TEST_ROOM_1" }),
      [weekly()],
      [],
    );
    expect(conflicts.some((row) => row.kind === "ROOM")).toBe(true);
  });

  it("TT-CONFLICT-04 allows a non-overlapping class", () => {
    const conflicts = findPublishConflicts(
      weekly({ id: "new", startTime: "11:00", endTime: "12:00", facultyProfileId: facultyB, sectionId: sectionB, room: null }),
      [weekly()],
      [],
    );
    expect(conflicts).toHaveLength(0);
  });

  it("TT-CONFLICT-05 one-off conflicts against an applicable weekly schedule", () => {
    const conflicts = findPublishConflicts(
      weekly({
        id: "one-off",
        scheduleType: "ONE_OFF",
        dayOfWeek: null,
        specificDate: "2026-09-14",
        effectiveFrom: "2026-09-14",
        effectiveTo: null,
      }),
      [weekly()],
      [],
    );
    expect(conflicts.length).toBeGreaterThan(0);
  });

  it("TT-EX-03 blocks a reschedule into another class", () => {
    const parent = weekly();
    const other = weekly({
      id: "other",
      facultyProfileId: facultyB,
      startTime: "14:00",
      endTime: "15:00",
      room: null,
    });
    const conflicts = findRescheduleConflicts({
      parent,
      date: "2026-09-14",
      startTime: "14:00",
      endTime: "15:00",
      room: null,
      published: [parent, other],
      exceptions: [],
    });
    expect(conflicts.some((row) => row.kind === "SECTION")).toBe(true);
  });
});

describe("timetable exceptions and history helpers", () => {
  it("TT-EX-01 cancellation omits only that occurrence from scheduled classes", () => {
    const resolved = resolveEffectiveOccurrences({
      entries: [weekly()],
      exceptions: [{ entryId: "entry-1", date: "2026-09-14", type: "CANCELLED", startTime: null, endTime: null, room: null }],
      dates: ["2026-09-14", "2026-09-21"],
      labels: new Map(),
    });
    expect(resolved.find((row) => row.date === "2026-09-14")?.status).toBe("CANCELLED");
    expect(resolved.find((row) => row.date === "2026-09-21")?.status).toBe("SCHEDULED");
  });

  it("TT-EX-02 / TT-EX-04 reschedule changes only that occurrence time", () => {
    const resolved = resolveEffectiveOccurrences({
      entries: [weekly()],
      exceptions: [{ entryId: "entry-1", date: "2026-09-14", type: "RESCHEDULED", startTime: "14:00", endTime: "15:00", room: "TEST_ROOM_2" }],
      dates: ["2026-09-14", "2026-09-21"],
      labels: new Map(),
    });
    const changed = resolved.find((row) => row.date === "2026-09-14");
    const later = resolved.find((row) => row.date === "2026-09-21");
    expect(changed?.startTime).toBe("14:00");
    expect(changed?.status).toBe("RESCHEDULED");
    expect(later?.startTime).toBe("10:00");
  });

  it("TT-MAP-01 detects future published timetable after an assignment end date", () => {
    expect(hasFuturePublishedTimetable([weekly({ effectiveTo: "2026-12-31" })], "2026-09-30")).toBe(true);
    expect(hasFuturePublishedTimetable([weekly({ effectiveTo: "2026-09-15" })], "2026-09-30")).toBe(false);
  });

  it("rejects timetable outside the assignment period", () => {
    expect(
      scheduleWithinAssignmentPeriod(
        { scheduleType: "WEEKLY", effectiveFrom: "2026-07-01", effectiveTo: "2026-12-31" },
        { effectiveFrom: "2026-07-01", effectiveTo: "2026-09-30" },
      ),
    ).toBe(false);
  });
});
