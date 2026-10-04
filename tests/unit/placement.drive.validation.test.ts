import { describe, expect, it } from "vitest";
import { driveCancelSchema, driveInputSchema } from "@/lib/validation/placement";

const companyId = "11111111-1111-4111-8111-111111111111";

function validDraft(overrides: Record<string, unknown> = {}) {
  return {
    companyId,
    driveCode: " acme-d1 ",
    title: " Campus Drive ",
    jobRole: " Analyst ",
    employmentType: "FULL_TIME",
    workMode: "HYBRID",
    jobLocation: " Bengaluru ",
    ...overrides,
  };
}

describe("placement drive validation", () => {
  it("accepts a valid DRAFT and normalizes the drive code", () => {
    const result = driveInputSchema.safeParse(validDraft());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.driveCode).toBe("ACME-D1");
      expect(result.data.title).toBe("Campus Drive");
      expect(result.data.jobRole).toBe("Analyst");
      expect(result.data.jobLocation).toBe("Bengaluru");
      expect(result.data.ctcCurrency).toBe("INR");
      expect(result.data.applicationAudience).toBe("RESTRICTED");
      expect(result.data.jobDescription).toBeNull();
    }
  });

  it("rejects an invalid drive code", () => {
    expect(driveInputSchema.safeParse(validDraft({ driveCode: "ACME D1" })).success).toBe(false);
    expect(driveInputSchema.safeParse(validDraft({ driveCode: "-ACME" })).success).toBe(false);
    expect(driveInputSchema.safeParse(validDraft({ driveCode: " " })).success).toBe(false);
  });

  it("rejects a negative CTC value", () => {
    expect(driveInputSchema.safeParse(validDraft({ ctcMin: "-1" })).success).toBe(false);
    expect(driveInputSchema.safeParse(validDraft({ ctcMax: -5 })).success).toBe(false);
  });

  it("rejects ctc_max below ctc_min", () => {
    expect(
      driveInputSchema.safeParse(validDraft({ ctcMin: "12", ctcMax: "10" })).success,
    ).toBe(false);
  });

  it("accepts CTC when max is greater than or equal to min", () => {
    expect(driveInputSchema.safeParse(validDraft({ ctcMin: "10", ctcMax: "10" })).success).toBe(true);
    expect(driveInputSchema.safeParse(validDraft({ ctcMin: "10", ctcMax: "12" })).success).toBe(true);
  });

  it("rejects an invalid work mode", () => {
    expect(driveInputSchema.safeParse(validDraft({ workMode: "WFH" })).success).toBe(false);
    expect(driveInputSchema.safeParse(validDraft({ applicationAudience: "OPEN" })).success).toBe(true);
    expect(driveInputSchema.safeParse(validDraft({ applicationAudience: "PUBLIC" })).success).toBe(false);
  });

  it("rejects an invalid employment type", () => {
    expect(driveInputSchema.safeParse(validDraft({ employmentType: "PART_TIME" })).success).toBe(false);
  });

  it("rejects invalid date relationships", () => {
    expect(
      driveInputSchema.safeParse(
        validDraft({
          registrationOpensAt: "2099-12-15T10:00",
          registrationDeadline: "2099-12-14T10:00",
        }),
      ).success,
    ).toBe(false);
    expect(
      driveInputSchema.safeParse(
        validDraft({
          registrationDeadline: "2099-12-16T10:00",
          driveStartAt: "2099-12-15T10:00",
        }),
      ).success,
    ).toBe(false);
    expect(
      driveInputSchema.safeParse(
        validDraft({
          driveStartAt: "2099-12-16T10:00",
          driveEndAt: "2099-12-15T10:00",
        }),
      ).success,
    ).toBe(false);
  });

  it("requires a cancellation reason", () => {
    expect(
      driveCancelSchema.safeParse({
        id: companyId,
        expectedStatus: "DRAFT",
        reason: "  ",
      }).success,
    ).toBe(false);
    expect(
      driveCancelSchema.safeParse({
        id: companyId,
        expectedStatus: "OPEN",
        reason: "Company withdrew",
      }).success,
    ).toBe(true);
  });
});
