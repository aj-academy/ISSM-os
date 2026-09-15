import { describe, expect, it } from "vitest";
import { timetableEntryInputSchema, timetableRescheduleSchema } from "@/lib/validation/timetable";

const assignmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";

describe("timetable validation", () => {
  it("TT-BASE-08 rejects invalid start/end time", () => {
    const result = timetableEntryInputSchema.safeParse({
      facultyAssignmentId: assignmentId,
      scheduleType: "ONE_OFF",
      specificDate: "2026-09-15",
      startTime: "11:00",
      endTime: "10:00",
    });
    expect(result.success).toBe(false);
  });

  it("TT-BASE-09 weekly entry requires valid day and effective start", () => {
    const missing = timetableEntryInputSchema.safeParse({
      facultyAssignmentId: assignmentId,
      scheduleType: "WEEKLY",
      startTime: "10:00",
      endTime: "11:00",
    });
    expect(missing.success).toBe(false);
    const ok = timetableEntryInputSchema.safeParse({
      facultyAssignmentId: assignmentId,
      scheduleType: "WEEKLY",
      dayOfWeek: 1,
      effectiveFrom: "2026-07-01",
      effectiveTo: "2026-11-30",
      startTime: "10:00",
      endTime: "11:00",
    });
    expect(ok.success).toBe(true);
  });

  it("TT-BASE-10 one-off requires a specific date", () => {
    const missing = timetableEntryInputSchema.safeParse({
      facultyAssignmentId: assignmentId,
      scheduleType: "ONE_OFF",
      startTime: "10:00",
      endTime: "11:00",
    });
    expect(missing.success).toBe(false);
  });

  it("rejects zero-duration class", () => {
    const result = timetableEntryInputSchema.safeParse({
      facultyAssignmentId: assignmentId,
      scheduleType: "ONE_OFF",
      specificDate: "2026-09-15",
      startTime: "10:00",
      endTime: "10:00",
    });
    expect(result.success).toBe(false);
  });

  it("reschedule requires new end after start", () => {
    const result = timetableRescheduleSchema.safeParse({
      timetableEntryId: assignmentId,
      exceptionDate: "2026-09-15",
      newStartTime: "14:00",
      newEndTime: "13:00",
    });
    expect(result.success).toBe(false);
  });
});
