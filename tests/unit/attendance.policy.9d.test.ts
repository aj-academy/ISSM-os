import { describe, expect, it } from "vitest";
import {
  calculateAttendancePercentage,
  displayConductOrLifecycle,
  isConductedForCalculation,
  EXCLUDED_CONDUCT_STATUSES,
} from "@/lib/attendance/policy";
import {
  cancelAttendanceSessionSchema,
  declareCollegeLeaveSchema,
  markSessionNotConductedSchema,
} from "@/lib/validation/attendance";
import { ATTENDANCE_STATUSES, FACULTY_NOT_CONDUCTED_REASONS } from "@/types/attendance";

const uuid = "11111111-1111-4111-8111-111111111111";

describe("ATT-POL / ATT-CONDUCT / ATT-STUDENT Phase 9D policy", () => {
  it("ATT-POL statuses are PRESENT / ABSENT / OD only", () => {
    expect(ATTENDANCE_STATUSES).toEqual(["PRESENT", "ABSENT", "OD"]);
  });

  it("ATT-POL example (60 Present + 15 OD) / (60+15+20 Absent) = 78.95 meets threshold", () => {
    const statuses = [
      ...Array(60).fill("PRESENT" as const),
      ...Array(15).fill("OD" as const),
      ...Array(20).fill("ABSENT" as const),
    ];
    const result = calculateAttendancePercentage(statuses, 75);
    expect(result.ok).toBe(true);
    expect(result.attendedCount).toBe(75);
    expect(result.countedSessions).toBe(95);
    expect(result.percentage).toBe(78.95);
    expect(result.meetsThreshold).toBe(true);
    expect(result.statusLabel).toBe("Meets 75% Requirement");
  });

  it("ATT-POL excludes non-conducted sessions from academic %", () => {
    expect(isConductedForCalculation("CONDUCTED")).toBe(true);
    for (const status of EXCLUDED_CONDUCT_STATUSES) {
      expect(isConductedForCalculation(status)).toBe(false);
    }
    expect(
      displayConductOrLifecycle({
        lifecycleStatus: "SUBMITTED",
        conductStatus: "NO_CLASS",
      }),
    ).toBe("No Class");
    expect(
      displayConductOrLifecycle({
        lifecycleStatus: null,
        conductStatus: null,
        collegeLeave: true,
      }),
    ).toBe("College Leave");
  });

  it("ATT-CONDUCT faculty not-conducted reasons are No Class / Faculty Leave", () => {
    expect(FACULTY_NOT_CONDUCTED_REASONS).toEqual(["NO_CLASS", "FACULTY_LEAVE"]);
    expect(
      markSessionNotConductedSchema.safeParse({
        sessionId: uuid,
        conductStatus: "NO_CLASS",
        reason: "Room unavailable",
      }).success,
    ).toBe(true);
    expect(
      markSessionNotConductedSchema.safeParse({
        sessionId: uuid,
        conductStatus: "COLLEGE_LEAVE",
      }).success,
    ).toBe(false);
    expect(
      cancelAttendanceSessionSchema.safeParse({
        sessionId: uuid,
        reason: "Submitted in error",
      }).success,
    ).toBe(true);
    expect(
      declareCollegeLeaveSchema.safeParse({
        attendanceDate: "2026-09-22",
        programmeId: uuid,
        batchId: uuid,
        semesterId: uuid,
        sectionId: uuid,
        reason: "Institutional holiday",
      }).success,
    ).toBe(true);
  });

  it("ATT-STUDENT academic % ignores empty conducted set", () => {
    const empty = calculateAttendancePercentage([]);
    expect(empty.ok).toBe(false);
    expect(empty.percentage).toBeNull();
    expect(empty.statusLabel).toBe("No conducted classes recorded yet.");
  });
});
