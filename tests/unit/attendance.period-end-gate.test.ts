import { describe, expect, it } from "vitest";
import {
  isPeriodFinishedForAttendance,
  periodFinishBlockedReason,
} from "@/lib/attendance/period-end-gate";

describe("period end gate for Class Finished", () => {
  it("allows past civil dates regardless of clock", () => {
    expect(
      isPeriodFinishedForAttendance({
        attendanceDate: "2026-11-10",
        endTime: "23:59",
        civilToday: "2026-11-12",
        nowClockHm: "08:00",
      }),
    ).toBe(true);
    expect(
      periodFinishBlockedReason({
        attendanceDate: "2026-11-10",
        endTime: "23:59",
        civilToday: "2026-11-12",
        nowClockHm: "08:00",
      }),
    ).toBeNull();
  });

  it("blocks today before end time and allows after", () => {
    expect(
      isPeriodFinishedForAttendance({
        attendanceDate: "2026-11-12",
        endTime: "10:00",
        civilToday: "2026-11-12",
        nowClockHm: "09:59",
      }),
    ).toBe(false);
    expect(
      periodFinishBlockedReason({
        attendanceDate: "2026-11-12",
        endTime: "10:00:00",
        civilToday: "2026-11-12",
        nowClockHm: "09:59",
      }),
    ).toContain("after 10:00");
    expect(
      isPeriodFinishedForAttendance({
        attendanceDate: "2026-11-12",
        endTime: "10:00",
        civilToday: "2026-11-12",
        nowClockHm: "10:00",
      }),
    ).toBe(true);
  });

  it("blocks future civil dates", () => {
    expect(
      isPeriodFinishedForAttendance({
        attendanceDate: "2026-11-13",
        endTime: "08:00",
        civilToday: "2026-11-12",
        nowClockHm: "23:59",
      }),
    ).toBe(false);
  });
});
