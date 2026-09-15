import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertSectionCompatibility,
  assertSubjectSemester,
  resolveInstitutionId,
} from "@/server/services/academic-masters/hierarchy";

const institutionA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const institutionB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const programmeA = "11111111-1111-4111-8111-111111111111";
const programmeB = "22222222-2222-4222-8222-222222222222";

describe("academic master hierarchy", () => {
  it("MASTER-10 rejects a section whose batch and semester belong to different programmes", () => {
    expect(() =>
      assertSectionCompatibility(
        institutionA,
        {
          id: "batch-a",
          institution_id: institutionA,
          programme_id: programmeA,
          status: "ACTIVE",
        },
        {
          id: "sem-b",
          institution_id: institutionA,
          programme_id: programmeB,
          status: "ACTIVE",
        },
      ),
    ).toThrow(AppError);
  });

  it("MASTER-10 accepts a compatible batch and semester", () => {
    expect(() =>
      assertSectionCompatibility(
        institutionA,
        {
          id: "batch-a",
          institution_id: institutionA,
          programme_id: programmeA,
          status: "ACTIVE",
        },
        {
          id: "sem-a",
          institution_id: institutionA,
          programme_id: programmeA,
          status: "ACTIVE",
        },
      ),
    ).not.toThrow();
  });

  it("rejects a subject semester from another programme", () => {
    expect(() =>
      assertSubjectSemester(
        institutionA,
        { id: programmeA, institution_id: institutionA, status: "ACTIVE" },
        {
          id: "sem-b",
          institution_id: institutionA,
          programme_id: programmeB,
          status: "ACTIVE",
        },
      ),
    ).toThrow(AppError);
  });

  it("MASTER-13 ignores a spoofed institution and keeps the session institution", () => {
    expect(resolveInstitutionId(institutionA)).toBe(institutionA);
    expect(() => resolveInstitutionId(institutionA, institutionB)).toThrow(AppError);
  });
});
