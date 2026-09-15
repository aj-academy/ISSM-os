export type EligibilityReasonCode =
  | "ELIGIBLE"
  | "STUDENT_NOT_ACTIVE"
  | "NO_ACTIVE_ENROLMENT"
  | "MULTIPLE_ACTIVE_ENROLMENTS"
  | "PROGRAMME_NOT_ELIGIBLE"
  | "BATCH_NOT_ELIGIBLE"
  | "SEMESTER_NOT_ELIGIBLE"
  | "SECTION_NOT_ELIGIBLE"
  | "SPECIALIZATION_NOT_ELIGIBLE";

export const ELIGIBILITY_REASON_CODES = [
  "ELIGIBLE",
  "STUDENT_NOT_ACTIVE",
  "NO_ACTIVE_ENROLMENT",
  "MULTIPLE_ACTIVE_ENROLMENTS",
  "PROGRAMME_NOT_ELIGIBLE",
  "BATCH_NOT_ELIGIBLE",
  "SEMESTER_NOT_ELIGIBLE",
  "SECTION_NOT_ELIGIBLE",
  "SPECIALIZATION_NOT_ELIGIBLE",
] as const satisfies readonly EligibilityReasonCode[];

export const ELIGIBILITY_REASON_LABELS: Record<EligibilityReasonCode, string> = {
  ELIGIBLE: "Eligible",
  STUDENT_NOT_ACTIVE: "Student is not active",
  NO_ACTIVE_ENROLMENT: "No active academic enrolment",
  MULTIPLE_ACTIVE_ENROLMENTS: "Multiple active enrolments",
  PROGRAMME_NOT_ELIGIBLE: "Programme is not eligible",
  BATCH_NOT_ELIGIBLE: "Batch is not eligible",
  SEMESTER_NOT_ELIGIBLE: "Semester is not eligible",
  SECTION_NOT_ELIGIBLE: "Section is not eligible",
  SPECIALIZATION_NOT_ELIGIBLE: "Specialization is not eligible",
};

export type EligibilityCriteria = {
  programmeIds: string[];
  batchIds: string[];
  semesterIds: string[];
  sectionIds: string[];
  specializationIds: string[];
};

export type EligibilityStudentInput = {
  studentStatus: string;
  activeEnrolmentCount: number;
  programmeId: string | null;
  batchId: string | null;
  semesterId: string | null;
  sectionId: string | null;
  specializationId: string | null;
};

export type EligibilityDecision = {
  eligible: boolean;
  reasonCodes: EligibilityReasonCode[];
};

function dimensionMismatch(
  selected: string[],
  value: string | null,
): boolean {
  if (selected.length === 0) return false;
  return value == null || !selected.includes(value);
}

export function normalizeIdList(values: string[] | null | undefined) {
  return [...new Set((values ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean))].sort();
}

export function criteriaEqual(left: EligibilityCriteria, right: EligibilityCriteria) {
  return (
    normalizeIdList(left.programmeIds).join() === normalizeIdList(right.programmeIds).join() &&
    normalizeIdList(left.batchIds).join() === normalizeIdList(right.batchIds).join() &&
    normalizeIdList(left.semesterIds).join() === normalizeIdList(right.semesterIds).join() &&
    normalizeIdList(left.sectionIds).join() === normalizeIdList(right.sectionIds).join() &&
    normalizeIdList(left.specializationIds).join() ===
      normalizeIdList(right.specializationIds).join()
  );
}

export function evaluateStudentEligibility(
  student: EligibilityStudentInput,
  criteria: EligibilityCriteria,
): EligibilityDecision {
  const reasons: EligibilityReasonCode[] = [];
  const programmeIds = normalizeIdList(criteria.programmeIds);
  const batchIds = normalizeIdList(criteria.batchIds);
  const semesterIds = normalizeIdList(criteria.semesterIds);
  const sectionIds = normalizeIdList(criteria.sectionIds);
  const specializationIds = normalizeIdList(criteria.specializationIds);

  if (student.studentStatus !== "ACTIVE") {
    reasons.push("STUDENT_NOT_ACTIVE");
  }
  if (student.activeEnrolmentCount <= 0) {
    reasons.push("NO_ACTIVE_ENROLMENT");
  }
  if (student.activeEnrolmentCount > 1) {
    reasons.push("MULTIPLE_ACTIVE_ENROLMENTS");
  }
  if (student.activeEnrolmentCount === 1) {
    if (dimensionMismatch(programmeIds, student.programmeId)) {
      reasons.push("PROGRAMME_NOT_ELIGIBLE");
    }
    if (dimensionMismatch(batchIds, student.batchId)) {
      reasons.push("BATCH_NOT_ELIGIBLE");
    }
    if (dimensionMismatch(semesterIds, student.semesterId)) {
      reasons.push("SEMESTER_NOT_ELIGIBLE");
    }
    if (dimensionMismatch(sectionIds, student.sectionId)) {
      reasons.push("SECTION_NOT_ELIGIBLE");
    }
    if (dimensionMismatch(specializationIds, student.specializationId)) {
      reasons.push("SPECIALIZATION_NOT_ELIGIBLE");
    }
  }

  if (reasons.length === 0) {
    return { eligible: true, reasonCodes: ["ELIGIBLE"] };
  }
  return { eligible: false, reasonCodes: reasons };
}

export function formatEligibilityReasons(codes: string[]) {
  return codes
    .map((code) =>
      code in ELIGIBILITY_REASON_LABELS
        ? ELIGIBILITY_REASON_LABELS[code as EligibilityReasonCode]
        : code,
    )
    .join("; ");
}
