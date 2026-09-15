import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { assertDriveSchedule } from "@/lib/placement/drive-lifecycle";
import {
  assertInstitutionTimeZone,
  civilDateTimeToUtcIso,
  toInstitutionInstant,
  utcIsoToCivilDateTime,
} from "@/lib/placement/institution-datetime";

describe("placement drive institution timezone", () => {
  it("interprets datetime-local values in the institution timezone", () => {
    expect(civilDateTimeToUtcIso("2026-10-10T10:00", "Asia/Kolkata")).toBe("2026-10-10T04:30:00.000Z");
  });

  it("round-trips Asia/Kolkata 2026-10-10T10:00 back to the same civil value", () => {
    const stored = civilDateTimeToUtcIso("2026-10-10T10:00", "Asia/Kolkata");
    expect(utcIsoToCivilDateTime(stored, "Asia/Kolkata")).toBe("2026-10-10T10:00");
  });

  it("does not use the server/Node timezone for naive datetimes", () => {
    expect(civilDateTimeToUtcIso("2026-10-10T10:00", "Asia/Kolkata")).toBe("2026-10-10T04:30:00.000Z");
    expect(civilDateTimeToUtcIso("2026-10-10T10:00", "UTC")).toBe("2026-10-10T10:00:00.000Z");
    expect(civilDateTimeToUtcIso("2026-10-10T10:00", "Pacific/Honolulu")).toBe(
      "2026-10-10T20:00:00.000Z",
    );
  });

  it("interprets UTC institution wall time as UTC", () => {
    expect(civilDateTimeToUtcIso("2026-10-10T10:00", "UTC")).toBe("2026-10-10T10:00:00.000Z");
    expect(utcIsoToCivilDateTime("2026-10-10T10:00:00.000Z", "UTC")).toBe("2026-10-10T10:00");
  });

  it("uses IANA daylight-saving offsets for America/New_York", () => {
    expect(civilDateTimeToUtcIso("2026-07-10T10:00", "America/New_York")).toBe(
      "2026-07-10T14:00:00.000Z",
    );
    expect(civilDateTimeToUtcIso("2026-01-10T10:00", "America/New_York")).toBe(
      "2026-01-10T15:00:00.000Z",
    );
    expect(utcIsoToCivilDateTime("2026-07-10T14:00:00.000Z", "America/New_York")).toBe(
      "2026-07-10T10:00",
    );
    expect(() => civilDateTimeToUtcIso("2026-03-08T02:30", "America/New_York")).toThrow(AppError);
  });

  it("rejects a missing timezone when converting naive datetimes", () => {
    expect(() => toInstitutionInstant("2026-10-10T10:00", null)).toThrow(AppError);
    expect(() => toInstitutionInstant("2026-10-10T10:00", "  ")).toThrow(
      /Institution timezone must be configured/,
    );
    expect(() => assertInstitutionTimeZone(null)).toThrow(AppError);
    expect(toInstitutionInstant("2026-10-10T04:30:00.000Z", null)).toBe("2026-10-10T04:30:00.000Z");
  });

  it("rejects an invalid IANA timezone", () => {
    expect(() => civilDateTimeToUtcIso("2026-10-10T10:00", "Not/AZone")).toThrow(AppError);
    expect(() => assertInstitutionTimeZone("Not/AZone")).toThrow(
      /Institution timezone must be configured/,
    );
  });

  it("compares registration deadlines against now using the converted instant", () => {
    const opens = civilDateTimeToUtcIso("2099-12-01T10:00", "Asia/Kolkata");
    const deadline = civilDateTimeToUtcIso("2099-12-10T10:00", "Asia/Kolkata");
    const start = civilDateTimeToUtcIso("2099-12-12T10:00", "Asia/Kolkata");
    expect(() =>
      assertDriveSchedule({
        registrationOpensAt: opens,
        registrationDeadline: deadline,
        driveStartAt: start,
        driveEndAt: null,
        requireOpenFields: true,
        now: new Date("2026-09-15T00:00:00.000Z"),
      }),
    ).not.toThrow();

    const pastDeadline = civilDateTimeToUtcIso("2020-01-02T10:00", "Asia/Kolkata");
    expect(() =>
      assertDriveSchedule({
        registrationOpensAt: civilDateTimeToUtcIso("2020-01-01T10:00", "Asia/Kolkata"),
        registrationDeadline: pastDeadline,
        driveStartAt: civilDateTimeToUtcIso("2020-01-03T10:00", "Asia/Kolkata"),
        driveEndAt: null,
        requireOpenFields: true,
        now: new Date("2026-09-15T00:00:00.000Z"),
      }),
    ).toThrow(AppError);
  });

  it("converts stored timestamptz values back to datetime-local for the edit form", () => {
    expect(utcIsoToCivilDateTime("2026-10-10T04:30:00.000Z", "Asia/Kolkata")).toBe("2026-10-10T10:00");
  });
});
