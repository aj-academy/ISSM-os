/** Specialization applies from Semester 3 onward (sequence_no >= 3). */
export const SPECIALIZATION_MIN_SEMESTER_SEQUENCE = 3;

export function specializationAppliesForSemesterSequence(
  sequenceNo: number | null | undefined,
): boolean {
  if (sequenceNo == null || !Number.isFinite(sequenceNo)) return false;
  return Number(sequenceNo) >= SPECIALIZATION_MIN_SEMESTER_SEQUENCE;
}

export function specializationFieldLabel(applies: boolean) {
  return applies ? "Specialization" : "Specialization (from Semester 3)";
}

export function specializationHelperText(applies: boolean) {
  if (applies) {
    return "Choose one college-configured specialization for this student.";
  }
  return "Not required in Semesters 1–2. Specialization is selected from Semester 3 onward.";
}
