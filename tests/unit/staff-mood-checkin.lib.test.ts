import { describe, expect, it } from "vitest";
import {
  STAFF_MOOD_OPTIONS,
  isStaffMoodCheckinEligible,
  isStaffMoodScore,
  moodCheckinSessionKey,
  staffMoodCivilToday,
  staffMoodOptionFor,
} from "@/lib/wellbeing/mood-checkin";
import { isStaffMoodCheckinEnabled } from "@/lib/wellbeing/staff-mood-feature";

describe("staff mood check-in helpers", () => {
  it("exposes five accessible mood options", () => {
    expect(STAFF_MOOD_OPTIONS).toHaveLength(5);
    expect(STAFF_MOOD_OPTIONS.map((o) => o.score)).toEqual([1, 2, 3, 4, 5]);
    expect(STAFF_MOOD_OPTIONS.map((o) => o.label)).toEqual([
      "Very Low",
      "Low",
      "Okay",
      "Good",
      "Great",
    ]);
    for (const option of STAFF_MOOD_OPTIONS) {
      expect(option.emoji.length).toBeGreaterThan(0);
      expect(isStaffMoodScore(option.score)).toBe(true);
      expect(staffMoodOptionFor(option.score).label).toBe(option.label);
    }
  });

  it("treats Asia/Kolkata as the default civil timezone", () => {
    const today = staffMoodCivilToday(null);
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(staffMoodCivilToday("Asia/Kolkata")).toBe(today);
    expect(staffMoodCivilToday("")).toBe(today);
  });

  it("excludes pure students from staff check-in eligibility", () => {
    expect(isStaffMoodCheckinEligible(["STUDENT"])).toBe(false);
    expect(isStaffMoodCheckinEligible(["FACULTY"])).toBe(true);
    expect(isStaffMoodCheckinEligible(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(isStaffMoodCheckinEligible(["STUDENT", "FACULTY"])).toBe(true);
    expect(isStaffMoodCheckinEligible([])).toBe(true);
    expect(
      isStaffMoodCheckinEligible(["STUDENT"], [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }]),
    ).toBe(true);
  });

  it("builds a stable per-user daily session key", () => {
    expect(moodCheckinSessionKey("user-1", "2026-11-16")).toBe(
      "issm-staff-mood-checkin:user-1:2026-11-16",
    );
  });

  it("keeps the master feature flag OFF by default", () => {
    expect(isStaffMoodCheckinEnabled(undefined)).toBe(false);
    expect(isStaffMoodCheckinEnabled("")).toBe(false);
    expect(isStaffMoodCheckinEnabled("false")).toBe(false);
    expect(isStaffMoodCheckinEnabled("true")).toBe(true);
    expect(isStaffMoodCheckinEnabled("1")).toBe(true);
  });
});
