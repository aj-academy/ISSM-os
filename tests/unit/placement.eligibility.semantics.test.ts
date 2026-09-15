import { describe, expect, it } from "vitest";
import { evaluateStudentEligibility, type EligibilityCriteria } from "@/lib/placement/eligibility";

const unrestricted: EligibilityCriteria = {
  programmeIds: [],
  batchIds: [],
  semesterIds: [],
  sectionIds: [],
  specializationIds: [],
};

const matching = {
  studentStatus: "ACTIVE",
  activeEnrolmentCount: 1,
  programmeId: "prog-bba",
  batchId: "batch-2024",
  semesterId: "sem-5",
  sectionId: "sec-a",
  specializationId: "spec-fin",
};

describe("placement eligibility semantics", () => {
  it("treats an empty programme dimension as unrestricted", () => {
    const result = evaluateStudentEligibility(matching, unrestricted);
    expect(result.eligible).toBe(true);
    expect(result.reasonCodes).toEqual(["ELIGIBLE"]);
  });

  it("treats empty batch, semester, and section dimensions as unrestricted", () => {
    const result = evaluateStudentEligibility(matching, {
      ...unrestricted,
      programmeIds: ["prog-bba"],
    });
    expect(result.eligible).toBe(true);
  });

  it("accepts a matching programme and rejects a mismatch", () => {
    expect(
      evaluateStudentEligibility(matching, { ...unrestricted, programmeIds: ["prog-bba"] }).eligible,
    ).toBe(true);
    expect(
      evaluateStudentEligibility(matching, { ...unrestricted, programmeIds: ["prog-bcom"] }).reasonCodes,
    ).toContain("PROGRAMME_NOT_ELIGIBLE");
  });

  it("uses OR within the same dimension", () => {
    const result = evaluateStudentEligibility(matching, {
      ...unrestricted,
      programmeIds: ["prog-bcom", "prog-bba"],
    });
    expect(result.eligible).toBe(true);
  });

  it("accepts matching batch/semester/section and rejects mismatches", () => {
    expect(
      evaluateStudentEligibility(matching, { ...unrestricted, batchIds: ["batch-2024"] }).eligible,
    ).toBe(true);
    expect(
      evaluateStudentEligibility(matching, { ...unrestricted, batchIds: ["batch-2023"] }).reasonCodes,
    ).toContain("BATCH_NOT_ELIGIBLE");
    expect(
      evaluateStudentEligibility(matching, { ...unrestricted, semesterIds: ["sem-6"] }).reasonCodes,
    ).toContain("SEMESTER_NOT_ELIGIBLE");
    expect(
      evaluateStudentEligibility(matching, { ...unrestricted, sectionIds: ["sec-b"] }).reasonCodes,
    ).toContain("SECTION_NOT_ELIGIBLE");
  });

  it("combines different restricted dimensions with AND", () => {
    const result = evaluateStudentEligibility(matching, {
      ...unrestricted,
      programmeIds: ["prog-bba", "prog-bcom"],
      batchIds: ["batch-2023"],
      semesterIds: ["sem-5"],
    });
    expect(result.eligible).toBe(false);
    expect(result.reasonCodes).toEqual(["BATCH_NOT_ELIGIBLE"]);
  });

  it("supports specialization when a restriction is set", () => {
    expect(
      evaluateStudentEligibility(matching, {
        ...unrestricted,
        specializationIds: ["spec-fin"],
      }).eligible,
    ).toBe(true);
    expect(
      evaluateStudentEligibility(
        { ...matching, specializationId: null },
        { ...unrestricted, specializationIds: ["spec-fin"] },
      ).reasonCodes,
    ).toContain("SPECIALIZATION_NOT_ELIGIBLE");
  });

  it("marks inactive students not eligible", () => {
    const result = evaluateStudentEligibility({ ...matching, studentStatus: "INACTIVE" }, unrestricted);
    expect(result.eligible).toBe(false);
    expect(result.reasonCodes).toEqual(["STUDENT_NOT_ACTIVE"]);
  });

  it("marks a student with no active enrolment not eligible", () => {
    const result = evaluateStudentEligibility(
      { ...matching, activeEnrolmentCount: 0, programmeId: null, batchId: null, semesterId: null, sectionId: null, specializationId: null },
      { ...unrestricted, programmeIds: ["prog-bba"] },
    );
    expect(result.eligible).toBe(false);
    expect(result.reasonCodes).toEqual(["NO_ACTIVE_ENROLMENT"]);
  });

  it("fails safely on multiple active enrolments without choosing one", () => {
    const result = evaluateStudentEligibility(
      { ...matching, activeEnrolmentCount: 2 },
      { ...unrestricted, programmeIds: ["prog-bba"] },
    );
    expect(result.eligible).toBe(false);
    expect(result.reasonCodes).toEqual(["MULTIPLE_ACTIVE_ENROLMENTS"]);
    expect(result.reasonCodes).not.toContain("PROGRAMME_NOT_ELIGIBLE");
  });
});
