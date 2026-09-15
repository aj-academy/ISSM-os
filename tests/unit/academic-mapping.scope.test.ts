import { describe, expect, it } from "vitest";
import { anyScopeMatches, sameAcademicPlacement, scopeMatches } from "@/lib/academic/scope";
import { assertEnrolmentHierarchy, assertAssignmentHierarchy, assertScopeHierarchy } from "@/lib/academic/hierarchy";
import { AppError } from "@/lib/errors/app-error";

const institution = "11111111-1111-4111-8111-111111111111";
const programme = { id: "p1", institution_id: institution, status: "ACTIVE" };
const batch = { id: "b1", institution_id: institution, programme_id: "p1", status: "ACTIVE" };
const semester = { id: "s1", institution_id: institution, programme_id: "p1", status: "ACTIVE" };
const section = { id: "sec1", institution_id: institution, batch_id: "b1", semester_id: "s1", status: "ACTIVE" };

describe("coordinator scope matching", () => {
  it("SCOPE-01 programme-level scope includes descendants", () => {
    expect(
      scopeMatches(
        { programmeId: "p1", batchId: null, semesterId: null, sectionId: null },
        { programmeId: "p1", batchId: "b1", semesterId: "s1", sectionId: "sec1" },
      ),
    ).toBe(true);
  });

  it("SCOPE-02 section-level scope does not include sibling Section B", () => {
    expect(
      scopeMatches(
        { programmeId: "p1", batchId: "b1", semesterId: "s1", sectionId: "secA" },
        { programmeId: "p1", batchId: "b1", semesterId: "s1", sectionId: "secB" },
      ),
    ).toBe(false);
  });

  it("MAP-10 programme A scope does not match programme B", () => {
    expect(
      anyScopeMatches(
        [{ programmeId: "pA", batchId: null, semesterId: null, sectionId: null }],
        { programmeId: "pB", batchId: "b1", semesterId: "s1", sectionId: "sec1" },
      ),
    ).toBe(false);
  });
});

describe("enrolment hierarchy", () => {
  it("ENR-06 rejects a batch from another programme", () => {
    expect(() =>
      assertEnrolmentHierarchy(institution, {
        programme,
        batch: { ...batch, programme_id: "p2" },
        semester,
        section,
      }),
    ).toThrow(AppError);
  });

  it("ENR-07 rejects an incompatible section", () => {
    expect(() =>
      assertEnrolmentHierarchy(institution, {
        programme,
        batch,
        semester,
        section: { ...section, batch_id: "other-batch" },
      }),
    ).toThrow(AppError);
  });

  it("ENR-01 accepts a valid placement", () => {
    expect(() =>
      assertEnrolmentHierarchy(institution, { programme, batch, semester, section }),
    ).not.toThrow();
  });

  it("rejects archived masters for new use", () => {
    expect(() =>
      assertEnrolmentHierarchy(institution, {
        programme: { ...programme, status: "ARCHIVED" },
        batch,
        semester,
        section,
      }),
    ).toThrow(AppError);
  });

  it("MAP-01 assignment requires a subject in the same programme", () => {
    expect(() =>
      assertAssignmentHierarchy(institution, {
        programme,
        batch,
        semester,
        section,
        subject: { id: "sub1", institution_id: institution, programme_id: "p2", semester_id: null, status: "ACTIVE" },
      }),
    ).toThrow(AppError);
  });
});

describe("scope hierarchy validation", () => {
  it("SCOPE-03 rejects a contradictory batch/programme pair", () => {
    expect(() =>
      assertScopeHierarchy(institution, {
        programme,
        batch: { ...batch, programme_id: "p2" },
        semester: null,
        section: null,
      }),
    ).toThrow(AppError);
  });
});

describe("progression comparison", () => {
  it("treats identical placements as a no-op", () => {
    const current = { programmeId: "p1", batchId: "b1", semesterId: "s1", sectionId: "sec1", specializationId: null };
    expect(sameAcademicPlacement(current, current)).toBe(true);
    expect(sameAcademicPlacement(current, { ...current, sectionId: "sec2" })).toBe(false);
  });
});
