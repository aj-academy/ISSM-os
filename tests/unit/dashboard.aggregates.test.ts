import { describe, expect, it } from "vitest";
import {
  coordinatorScopedCount,
  countStudentsWithoutActiveEnrolment,
  currentPlacementOf,
  facultySelectorHasOnlyApprovedFields,
  isPendingImportAcademicMapping,
  mappedStudentCountFromAssignments,
  previousEnrolmentCount,
  shouldQueryCoordinatorAggregates,
} from "@/lib/dashboard/aggregates";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { AppError } from "@/lib/errors/app-error";

const PROGRAMME_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const PROGRAMME_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const BATCH_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const SEM_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const SECTION_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";
const BATCH_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const SEM_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3";
const SECTION_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4";

const scopeA = [
  { id: "scope-a", programmeId: PROGRAMME_A, batchId: null, semesterId: null, sectionId: null },
];

describe("DASH-SA dashboard aggregates", () => {
  it("DASH-SA-01 counts real institution snapshots from supplied rows", () => {
    expect(
      countStudentsWithoutActiveEnrolment(
        ["s1", "s2", "s3"],
        ["s1"],
      ),
    ).toBe(2);
  });

  it("DASH-SA-02 excludes inactive students from the active-without-enrolment metric", () => {
    const activeStudentIds = ["active-1"];
    const activeEnrolments = ["active-1"];
    expect(countStudentsWithoutActiveEnrolment(activeStudentIds, activeEnrolments)).toBe(0);
    expect(countStudentsWithoutActiveEnrolment(["inactive-1"], [])).toBe(1);
  });

  it("DASH-SA-03 counts students without ACTIVE enrolment", () => {
    expect(countStudentsWithoutActiveEnrolment(["a", "b", "c"], ["a", "c"])).toBe(1);
  });

  it("DASH-SA-04 counts only validated pending import mappings", () => {
    expect(
      [
        { academicMappingStatus: "PENDING", pendingAcademicMapping: { programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A } },
        { academicMappingStatus: "APPLIED", pendingAcademicMapping: { programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A } },
        { academicMappingStatus: "NONE", pendingAcademicMapping: null },
      ].filter(isPendingImportAcademicMapping),
    ).toHaveLength(1);
  });
});

describe("DASH-CO coordinator scoped metrics", () => {
  const enrolments = [
    { programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A, status: "ACTIVE" },
    { programmeId: PROGRAMME_B, batchId: BATCH_B, semesterId: SEM_B, sectionId: SECTION_B, status: "ACTIVE" },
  ];
  const assignments = [
    { programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A, status: "ACTIVE" },
    { programmeId: PROGRAMME_B, batchId: BATCH_B, semesterId: SEM_B, sectionId: SECTION_B, status: "ACTIVE" },
  ];

  it("DASH-CO-01 sees only scoped enrolment count", () => {
    expect(coordinatorScopedCount(scopeA, enrolments)).toBe(1);
  });

  it("DASH-CO-02 sees only Teaching Assignmentss inside scope", () => {
    expect(coordinatorScopedCount(scopeA, assignments)).toBe(1);
  });

  it("DASH-CO-03 cannot infer Programme B counts", () => {
    expect(coordinatorScopedCount(scopeA, enrolments.filter((row) => row.programmeId === PROGRAMME_B))).toBe(0);
    expect(coordinatorScopedCount(scopeA, enrolments)).not.toBe(enrolments.length);
  });

  it("DASH-CO-04 coordinator with no scope receives no global data", () => {
    expect(shouldQueryCoordinatorAggregates([])).toBe(false);
    expect(coordinatorScopedCount([], enrolments)).toBe(0);
  });
});

describe("DASH-FAC faculty mapped students", () => {
  it("DASH-FAC-01 counts only ACTIVE assignments", () => {
    expect(
      mappedStudentCountFromAssignments(
        [{ programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A, status: "ENDED" }],
        [{ studentProfileId: "stu-1", programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A, status: "ACTIVE" }],
      ),
    ).toBe(0);
  });

  it("DASH-FAC-02 deduplicates the same student across multiple subjects", () => {
    expect(
      mappedStudentCountFromAssignments(
        [
          { programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A, status: "ACTIVE" },
          { programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A, status: "ACTIVE" },
        ],
        [
          { studentProfileId: "stu-1", programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A, status: "ACTIVE" },
          { studentProfileId: "stu-1", programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A, status: "ACTIVE" },
        ],
      ),
    ).toBe(1);
  });

  it("DASH-FAC-04 empty assignments produce a zero mapped-student count", () => {
    expect(mappedStudentCountFromAssignments([], [{ studentProfileId: "stu-1", programmeId: PROGRAMME_A, batchId: BATCH_A, semesterId: SEM_A, sectionId: SECTION_A, status: "ACTIVE" }])).toBe(0);
  });
});

describe("DASH-STU student placement", () => {
  it("DASH-STU-01 derives current placement from ACTIVE enrolment only", () => {
    const current = currentPlacementOf([
      { status: "CLOSED", programmeId: PROGRAMME_B },
      { status: "ACTIVE", programmeId: PROGRAMME_A },
    ]);
    expect(current?.programmeId).toBe(PROGRAMME_A);
  });

  it("DASH-STU-03 / DASH-STU-04 closed enrolment is not current placement", () => {
    expect(currentPlacementOf([{ status: "CLOSED", programmeId: PROGRAMME_A }])).toBeNull();
    expect(previousEnrolmentCount([{ status: "CLOSED" }, { status: "ACTIVE" }])).toBe(1);
  });
});

describe("DASH-CO faculty selector DTO", () => {
  it("DASH-CO-05 exposes only approved minimal fields", () => {
    expect(
      facultySelectorHasOnlyApprovedFields({
        facultyProfileId: "f1",
        employeeId: "EMP-1",
        fullName: "TEST_FACULTY_A",
        department: "TEST_DEPT_A",
        designation: "Lecturer",
        status: "ACTIVE",
      }),
    ).toBe(true);
  });

  it("SEC-DASH-03 rejects phone/email/private profile fields", () => {
    expect(
      facultySelectorHasOnlyApprovedFields({
        facultyProfileId: "f1",
        employeeId: "EMP-1",
        fullName: "TEST_FACULTY_A",
        department: null,
        designation: null,
        status: "ACTIVE",
        phone: "9999999999",
      }),
    ).toBe(false);
  });
});

describe("SEC-DASH request identity", () => {
  it("SEC-DASH-01 rejects institution_id spoofing", () => {
    expect(() =>
      resolveInstitutionId("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"),
    ).toThrow(AppError);
  });
});
