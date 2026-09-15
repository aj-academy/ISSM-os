import { describe, expect, it } from "vitest";
import {
  academicYearInputSchema,
  batchInputSchema,
  programmeInputSchema,
  sectionInputSchema,
  semesterInputSchema,
  subjectInputSchema,
} from "@/lib/validation/academic-masters";

describe("academic master validation", () => {
  it("MASTER-01 accepts a valid programme", () => {
    const result = programmeInputSchema.safeParse({
      code: " TEST_PROGRAMME_A ",
      name: "Test Programme A",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.code).toBe("TEST_PROGRAMME_A");
    }
  });

  it("MASTER-02 rejects a blank programme code", () => {
    const result = programmeInputSchema.safeParse({
      code: "   ",
      name: "Test Programme A",
    });
    expect(result.success).toBe(false);
  });

  it("MASTER-07 rejects an academic year that ends before it starts", () => {
    const result = academicYearInputSchema.safeParse({
      code: "TEST_AY_A",
      name: "Test Academic Year A",
      startsOn: "2026-07-01",
      endsOn: "2026-06-01",
    });
    expect(result.success).toBe(false);
  });

  it("MASTER-07 accepts a valid academic year date range", () => {
    const result = academicYearInputSchema.safeParse({
      code: "TEST_AY_A",
      name: "Test Academic Year A",
      startsOn: "2026-07-01",
      endsOn: "2027-06-30",
    });
    expect(result.success).toBe(true);
  });

  it("MASTER-09 rejects a non-positive semester sequence", () => {
    const result = semesterInputSchema.safeParse({
      programmeId: "11111111-1111-4111-8111-111111111111",
      name: "Test Semester A",
      sequenceNo: 0,
    });
    expect(result.success).toBe(false);
  });

  it("requires related IDs for batch, section, and subject", () => {
    expect(batchInputSchema.safeParse({ name: "Test Batch A" }).success).toBe(false);
    expect(
      sectionInputSchema.safeParse({
        name: "Test Section A",
        batchId: "not-a-uuid",
        semesterId: "11111111-1111-4111-8111-111111111111",
      }).success,
    ).toBe(false);
    expect(
      subjectInputSchema.safeParse({
        programmeId: "11111111-1111-4111-8111-111111111111",
        code: "SUB_A",
        name: "Test Subject A",
      }).success,
    ).toBe(true);
  });
});
