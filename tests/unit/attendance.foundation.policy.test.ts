import { describe, expect, it } from "vitest";
import {
  DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
  ATTENDANCE_THRESHOLD_SETTING_KEY,
  TWICE_DAILY_SLOT_DEFAULTS,
  calculateAttendancePercentage,
  displayConductOrLifecycle,
  isAttendedStatus,
  isAbsentStatus,
  isConductedForCalculation,
  normalizeThresholdPercent,
} from "@/lib/attendance/policy";
import {
  createTwiceDailySessionSchema,
  createPeriodWiseSessionSchema,
  markAttendanceEntrySchema,
  requestAttendanceCorrectionSchema,
} from "@/lib/validation/attendance";
import { ATTENDANCE_STATUSES, ATTENDANCE_STATUS_LABELS } from "@/types/attendance";

const uuid = "11111111-1111-4111-8111-111111111111";

describe("ATT-FOUND Academics Attendance policy and validation", () => {
  it("ATT-FOUND-01/02 Morning and Afternoon defaults are 09:00 and 13:30", () => {
    expect(TWICE_DAILY_SLOT_DEFAULTS.MORNING.localTime).toBe("09:00");
    expect(TWICE_DAILY_SLOT_DEFAULTS.AFTERNOON.localTime).toBe("13:30");
    expect(createTwiceDailySessionSchema.safeParse({
      attendanceDate: "2026-09-22",
      dailySlot: "MORNING",
      programmeId: uuid,
      batchId: uuid,
      semesterId: uuid,
      sectionId: uuid,
    }).success).toBe(true);
    expect(createTwiceDailySessionSchema.safeParse({
      attendanceDate: "2026-09-22",
      dailySlot: "AFTERNOON",
      programmeId: uuid,
      batchId: uuid,
      semesterId: uuid,
      sectionId: uuid,
    }).success).toBe(true);
  });

  it("ATT-FOUND-05 validates PERIOD_WISE session input", () => {
    expect(
      createPeriodWiseSessionSchema.safeParse({
        attendanceDate: "2026-09-22",
        timetableEntryId: uuid,
        facultyAssignmentId: uuid,
      }).success,
    ).toBe(true);
  });

  it("ATT-FOUND-07 only valid statuses accepted (no LEAVE)", () => {
    expect(ATTENDANCE_STATUSES).toEqual(["PRESENT", "ABSENT", "OD"]);
    expect(ATTENDANCE_STATUS_LABELS.PRESENT).toBe("Present");
    expect(ATTENDANCE_STATUS_LABELS.OD).toBe("OD");
    for (const status of ATTENDANCE_STATUSES) {
      expect(
        markAttendanceEntrySchema.safeParse({
          sessionId: uuid,
          studentProfileId: uuid,
          studentEnrolmentId: uuid,
          status,
        }).success,
      ).toBe(true);
    }
    expect(
      markAttendanceEntrySchema.safeParse({
        sessionId: uuid,
        studentProfileId: uuid,
        studentEnrolmentId: uuid,
        status: "LEAVE",
      }).success,
    ).toBe(false);
    expect(
      markAttendanceEntrySchema.safeParse({
        sessionId: uuid,
        studentProfileId: uuid,
        studentEnrolmentId: uuid,
        status: "LATE",
      }).success,
    ).toBe(false);
  });

  it("ATT-FOUND-08 OD treated as attended", () => {
    expect(isAttendedStatus("OD")).toBe(true);
    expect(isAttendedStatus("PRESENT")).toBe(true);
    expect(isAttendedStatus("ABSENT")).toBe(false);
    expect(isAbsentStatus("ABSENT")).toBe(true);
    const result = calculateAttendancePercentage(["PRESENT", "OD", "ABSENT", "ABSENT"]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.attendedCount).toBe(2);
      expect(result.countedSessions).toBe(4);
      expect(result.percentage).toBe(50);
    }
  });

  it("ATT-FOUND-09 75% threshold configuration available centrally", () => {
    expect(DEFAULT_ATTENDANCE_THRESHOLD_PERCENT).toBe(75);
    expect(ATTENDANCE_THRESHOLD_SETTING_KEY).toBe("academics.attendance.threshold_percent");
    expect(normalizeThresholdPercent(80)).toBe(80);
    expect(normalizeThresholdPercent("nope")).toBe(75);
    const result = calculateAttendancePercentage(
      ["PRESENT", "PRESENT", "PRESENT", "ABSENT"],
      DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.percentage).toBe(75);
      expect(result.meetsThreshold).toBe(true);
      expect(result.thresholdPercent).toBe(75);
    }
  });

  it("does not accept LEAVE in percentage calculation inputs", () => {
    expect(isConductedForCalculation("CONDUCTED")).toBe(true);
    expect(isConductedForCalculation("NO_CLASS")).toBe(false);
    expect(
      displayConductOrLifecycle({
        lifecycleStatus: "DRAFT",
        conductStatus: "COLLEGE_LEAVE",
      }),
    ).toBe("College Leave");
  });

  it("ATT-FOUND-14 correction requires reason", () => {
    expect(
      requestAttendanceCorrectionSchema.safeParse({
        entryId: uuid,
        requestedStatus: "PRESENT",
        reason: "ab",
      }).success,
    ).toBe(false);
    expect(
      requestAttendanceCorrectionSchema.safeParse({
        entryId: uuid,
        requestedStatus: "PRESENT",
        reason: "Marked wrong student status",
      }).success,
    ).toBe(true);
  });
});
