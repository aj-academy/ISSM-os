import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  admissionCycleInputSchema,
  admissionIntakeInputSchema,
  admissionProgramOfferingInputSchema,
} from "@/lib/validation/admissions";

describe("Admissions masters: optional dates and capacity validation", () => {
  describe("admissionCycleInputSchema", () => {
    it("accepts valid cycle with all dates omitted / null", () => {
      const parsed = admissionCycleInputSchema.parse({
        code: "CYCLE-2027",
        name: "2027 Admissions Cycle",
        academicYearLabel: "2027-2029",
        startsOn: null,
        endsOn: null,
      });
      expect(parsed.startsOn).toBeNull();
      expect(parsed.endsOn).toBeNull();
    });

    it("accepts valid cycle with partial dates (start date only)", () => {
      const parsed = admissionCycleInputSchema.parse({
        code: "CYCLE-2027",
        name: "2027 Admissions Cycle",
        academicYearLabel: "2027-2029",
        startsOn: "2027-01-01",
      });
      expect(parsed.startsOn).toBe("2027-01-01");
      expect(parsed.endsOn).toBeNull();
    });

    it("accepts valid cycle with both dates ordered correctly", () => {
      const parsed = admissionCycleInputSchema.parse({
        code: "CYCLE-2027",
        name: "2027 Admissions Cycle",
        academicYearLabel: "2027-2029",
        startsOn: "2027-01-01",
        endsOn: "2027-12-31",
      });
      expect(parsed.startsOn).toBe("2027-01-01");
      expect(parsed.endsOn).toBe("2027-12-31");
    });

    it("rejects cycle when startsOn is after endsOn", () => {
      const result = admissionCycleInputSchema.safeParse({
        code: "CYCLE-2027",
        name: "2027 Admissions Cycle",
        academicYearLabel: "2027-2029",
        startsOn: "2027-12-31",
        endsOn: "2027-01-01",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain("End date must be on or after");
      }
    });
  });

  describe("admissionIntakeInputSchema", () => {
    it("accepts valid intake with dates omitted / null", () => {
      const parsed = admissionIntakeInputSchema.parse({
        admissionCycleId: "a0000000-0000-4000-8000-000000000001",
        code: "INTAKE-MBA-2027",
        name: "MBA 2027 Batch",
        startsOn: null,
        endsOn: null,
      });
      expect(parsed.startsOn).toBeNull();
      expect(parsed.endsOn).toBeNull();
    });

    it("enforces start <= end when both dates are provided on intake", () => {
      const bad = admissionIntakeInputSchema.safeParse({
        admissionCycleId: "a0000000-0000-4000-8000-000000000001",
        code: "INTAKE-MBA-2027",
        name: "MBA 2027 Batch",
        startsOn: "2027-09-01",
        endsOn: "2027-08-01",
      });
      expect(bad.success).toBe(false);

      const good = admissionIntakeInputSchema.safeParse({
        admissionCycleId: "a0000000-0000-4000-8000-000000000001",
        code: "INTAKE-MBA-2027",
        name: "MBA 2027 Batch",
        startsOn: "2027-08-01",
        endsOn: "2027-09-01",
      });
      expect(good.success).toBe(true);
    });
  });

  describe("admissionProgramOfferingInputSchema", () => {
    it("accepts valid offering with null timestamps and null capacity", () => {
      const parsed = admissionProgramOfferingInputSchema.parse({
        admissionIntakeId: "a0000000-0000-4000-8000-000000000001",
        programmeId: "a0000000-0000-4000-8000-000000000002",
        applicationOpensAt: null,
        applicationClosesAt: null,
        seatCapacity: null,
        waitlistCapacity: null,
      });
      expect(parsed.applicationOpensAt).toBeNull();
      expect(parsed.applicationClosesAt).toBeNull();
      expect(parsed.seatCapacity).toBeNull();
      expect(parsed.waitlistCapacity).toBeNull();
    });

    it("accepts partial timestamps (opensAt only)", () => {
      const parsed = admissionProgramOfferingInputSchema.parse({
        admissionIntakeId: "a0000000-0000-4000-8000-000000000001",
        programmeId: "a0000000-0000-4000-8000-000000000002",
        applicationOpensAt: "2027-01-01T00:00:00.000Z",
      });
      expect(parsed.applicationOpensAt).toBe("2027-01-01T00:00:00.000Z");
      expect(parsed.applicationClosesAt).toBeNull();
    });

    it("enforces opensAt < closesAt when both timestamps are provided", () => {
      const bad = admissionProgramOfferingInputSchema.safeParse({
        admissionIntakeId: "a0000000-0000-4000-8000-000000000001",
        programmeId: "a0000000-0000-4000-8000-000000000002",
        applicationOpensAt: "2027-09-01T00:00:00.000Z",
        applicationClosesAt: "2027-01-01T00:00:00.000Z",
      });
      expect(bad.success).toBe(false);

      const good = admissionProgramOfferingInputSchema.safeParse({
        admissionIntakeId: "a0000000-0000-4000-8000-000000000001",
        programmeId: "a0000000-0000-4000-8000-000000000002",
        applicationOpensAt: "2027-01-01T00:00:00.000Z",
        applicationClosesAt: "2027-09-01T00:00:00.000Z",
      });
      expect(good.success).toBe(true);
    });

    it("enforces seatCapacity > 0 when provided and allows positive capacity updates", () => {
      const bad = admissionProgramOfferingInputSchema.safeParse({
        admissionIntakeId: "a0000000-0000-4000-8000-000000000001",
        programmeId: "a0000000-0000-4000-8000-000000000002",
        seatCapacity: -5,
      });
      expect(bad.success).toBe(false);

      const zero = admissionProgramOfferingInputSchema.safeParse({
        admissionIntakeId: "a0000000-0000-4000-8000-000000000001",
        programmeId: "a0000000-0000-4000-8000-000000000002",
        seatCapacity: 0,
      });
      expect(zero.success).toBe(false);

      const valid = admissionProgramOfferingInputSchema.safeParse({
        admissionIntakeId: "a0000000-0000-4000-8000-000000000001",
        programmeId: "a0000000-0000-4000-8000-000000000002",
        seatCapacity: 120,
      });
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data.seatCapacity).toBe(120);
      }
    });
  });

  describe("Migration SQL validation", () => {
    it("contains nullable column alterations and safe triggers", () => {
      const sql = readFileSync(
        path.resolve(
          process.cwd(),
          "supabase/migrations/20261130230000_admissions_masters_optional_dates_and_capacity.sql",
        ),
        "utf8",
      );
      expect(sql).toContain("alter table public.admission_cycles");
      expect(sql).toContain("alter column starts_on drop not null");
      expect(sql).toContain("alter column ends_on drop not null");
      expect(sql).toContain("alter table public.admission_intakes");
      expect(sql).toContain("alter table public.admission_program_offerings");
      expect(sql).toContain("alter column application_opens_at drop not null");
      expect(sql).toContain("alter column application_closes_at drop not null");
      expect(sql).toContain("alter column seat_capacity drop not null");
      expect(sql).toContain("admission_intakes_assert_cycle_bounds");
      expect(sql).toContain("admission_program_offerings_assert_parents");
    });
  });
});
