import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import { assertCanManageAcademicMapping } from "@/lib/academic/authz";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { enrolmentInputSchema } from "@/lib/validation/academic-mapping";

describe("academic mapping authorization", () => {
  it("ENR-01 Super Admin can manage mappings", () => {
    expect(() => assertCanManageAcademicMapping(["SUPER_ADMIN"])).not.toThrow();
  });

  it("ENR-02 Student cannot create or change enrolment", () => {
    expect(() => assertCanManageAcademicMapping(["STUDENT"])).toThrow(AppError);
  });

  it("MAP-12 Student cannot manage faculty assignments", () => {
    expect(() => assertCanManageAcademicMapping(["STUDENT"])).toThrow(AppError);
  });

  it("MAP-09 Coordinator can manage mappings inside later scope checks", () => {
    expect(() => assertCanManageAcademicMapping(["FACULTY_COORDINATOR"])).not.toThrow();
  });

  it("SEC-02 Faculty cannot end another mapping through management authz", () => {
    expect(() => assertCanManageAcademicMapping(["FACULTY"])).toThrow(AppError);
  });

  it("SEC-01 institution spoofing is rejected", () => {
    expect(() =>
      resolveInstitutionId("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"),
    ).toThrow(AppError);
  });

  it("rejects free-text programme names", () => {
    const result = enrolmentInputSchema.safeParse({
      studentProfileId: "11111111-1111-4111-8111-111111111111",
      programmeId: "MBA",
      batchId: "11111111-1111-4111-8111-111111111111",
      semesterId: "11111111-1111-4111-8111-111111111111",
      sectionId: "11111111-1111-4111-8111-111111111111",
      effectiveFrom: "2026-06-01",
    });
    expect(result.success).toBe(false);
  });
});
