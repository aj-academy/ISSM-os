import { describe, expect, it } from "vitest";
import { addMinutesToTime, intervalsOverlap, timeToMinutes } from "@/lib/timetable/periods";
import { TIMETABLE_DURATION_OPTIONS } from "@/components/timetable/timetable-slot-assign-dialog";

describe("Timetable slot duration contract", () => {
  it("supports durations above 45 minutes", () => {
    expect(TIMETABLE_DURATION_OPTIONS).toEqual([45, 60, 75, 90, 120]);
  });

  it("calculates end time without silent 45-minute clamping", () => {
    expect(addMinutesToTime("09:00", 90)).toBe("10:30");
    expect(addMinutesToTime("09:00", 120)).toBe("11:00");
    expect(addMinutesToTime("14:15", 75)).toBe("15:30");
  });

  it("detects overlapping pending/persisted intervals for longer classes", () => {
    expect(intervalsOverlap("09:00", "10:30", "10:00", "10:45")).toBe(true);
    expect(intervalsOverlap("09:00", "10:30", "10:30", "11:15")).toBe(false);
    expect(timeToMinutes("10:30") - timeToMinutes("09:00")).toBe(90);
  });
});
