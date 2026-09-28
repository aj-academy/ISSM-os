import { describe, expect, it } from "vitest";
import {
  assessmentFilterChoices,
  assessmentScopeChoices,
  changeAssessmentFilterScope,
  changeAssessmentScope,
  combineAssessmentDateTime,
  EMPTY_ASSESSMENT_FORM,
  EMPTY_ASSESSMENT_SCOPE,
  restrictAssessmentScopeOptions,
  splitAssessmentCivilDateTime,
  validateCancelAssessmentForm,
  validateCreateAssessmentForm,
  validateDraftAssessmentForm,
  validateRescheduleForm,
  type AssessmentFormValues,
  type AssessmentScopeOptions,
} from "@/lib/academic/assessment-form";

const id = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;

const P1 = id(1);
const P2 = id(2);
const B1 = id(11);
const B2 = id(12);
const S1 = id(21);
const S2 = id(22);
const SEC1 = id(31);
const SEC2 = id(32);
const SUB1 = id(41);
const SUB_ANY = id(42);
const SUB2 = id(43);
const ASSESSMENT = id(99);

const OPTIONS: AssessmentScopeOptions = {
  programmes: [
    { id: P1, label: "BCA — Computer Applications" },
    { id: P2, label: "BBA — Business Administration" },
  ],
  batches: [
    { id: B1, label: "2025", programmeId: P1 },
    { id: B2, label: "2025", programmeId: P2 },
  ],
  semesters: [
    { id: S1, label: "Semester 1", programmeId: P1 },
    { id: S2, label: "Semester 1", programmeId: P2 },
  ],
  sections: [
    { id: SEC1, label: "A", batchId: B1, semesterId: S1 },
    { id: SEC2, label: "A", batchId: B2, semesterId: S2 },
  ],
  subjects: [
    { id: SUB1, label: "CS101 — Programming", programmeId: P1, semesterId: S1 },
    { id: SUB_ANY, label: "EN100 — English", programmeId: P1, semesterId: null },
    { id: SUB2, label: "BA101 — Management", programmeId: P2, semesterId: S2 },
  ],
};

const COMPLETE_SCOPE = {
  programmeId: P1,
  batchId: B1,
  semesterId: S1,
  sectionId: SEC1,
  subjectId: SUB1,
};

function validForm(overrides: Partial<AssessmentFormValues> = {}): AssessmentFormValues {
  return {
    ...EMPTY_ASSESSMENT_FORM,
    ...COMPLETE_SCOPE,
    title: "Unit Test 1",
    assessmentType: "INTERNAL_TEST",
    startDate: "2026-10-05",
    startTime: "09:30",
    maximumMarks: "50",
    ...overrides,
  };
}

describe("Dependent scope selectors", () => {
  it("AFM-01 children stay empty until parents are chosen", () => {
    const choices = assessmentScopeChoices(OPTIONS, EMPTY_ASSESSMENT_SCOPE);
    expect(choices.batches).toEqual([]);
    expect(choices.semesters).toEqual([]);
    expect(choices.sections).toEqual([]);
    expect(choices.subjects).toEqual([]);
  });

  it("AFM-02 children narrow to the selected parents", () => {
    const choices = assessmentScopeChoices(OPTIONS, { ...EMPTY_ASSESSMENT_SCOPE, programmeId: P1, batchId: B1, semesterId: S1 });
    expect(choices.batches.map((r) => r.id)).toEqual([B1]);
    expect(choices.semesters.map((r) => r.id)).toEqual([S1]);
    expect(choices.sections.map((r) => r.id)).toEqual([SEC1]);
    expect(choices.subjects.map((r) => r.id)).toEqual([SUB1, SUB_ANY]);
  });

  it("AFM-03 changing programme clears every stale child", () => {
    expect(changeAssessmentScope(OPTIONS, COMPLETE_SCOPE, "programmeId", P2)).toEqual({
      ...EMPTY_ASSESSMENT_SCOPE,
      programmeId: P2,
    });
  });

  it("AFM-04 changing semester clears section and a semester-bound subject only", () => {
    const withAnySubject = { ...COMPLETE_SCOPE, subjectId: SUB_ANY };
    expect(changeAssessmentScope(OPTIONS, withAnySubject, "semesterId", "")).toEqual({
      programmeId: P1,
      batchId: B1,
      semesterId: "",
      sectionId: "",
      subjectId: "",
    });
    expect(changeAssessmentScope(OPTIONS, COMPLETE_SCOPE, "semesterId", S1)).toEqual(COMPLETE_SCOPE);
  });

  it("AFM-05 filter selectors treat an empty parent as All and still clear stale children", () => {
    expect(assessmentFilterChoices(OPTIONS, EMPTY_ASSESSMENT_SCOPE).sections).toHaveLength(2);
    expect(changeAssessmentFilterScope(OPTIONS, COMPLETE_SCOPE, "programmeId", P2)).toEqual({
      ...EMPTY_ASSESSMENT_SCOPE,
      programmeId: P2,
    });
    expect(changeAssessmentFilterScope(OPTIONS, EMPTY_ASSESSMENT_SCOPE, "subjectId", SUB2).subjectId).toBe(SUB2);
  });

  it("AFM-06 coordinator options are restricted to assigned scopes", () => {
    const restricted = restrictAssessmentScopeOptions(OPTIONS, [
      { programmeId: P1, batchId: B1, semesterId: null, sectionId: null },
    ]);
    expect(restricted.programmes.map((r) => r.id)).toEqual([P1]);
    expect(restricted.batches.map((r) => r.id)).toEqual([B1]);
    expect(restricted.sections.map((r) => r.id)).toEqual([SEC1]);
    expect(restricted.subjects.map((r) => r.id)).toEqual([SUB1, SUB_ANY]);
    expect(restrictAssessmentScopeOptions(OPTIONS, []).programmes).toEqual([]);
    expect(
      restrictAssessmentScopeOptions(OPTIONS, [
        { programmeId: null, batchId: null, semesterId: null, sectionId: null },
      ]).programmes,
    ).toEqual([]);
  });
});

describe("Create form validation", () => {
  it("AFM-07 a complete form produces the Phase A create input", () => {
    const result = validateCreateAssessmentForm(validForm({ instructions: "  Bring ID  " }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({
        ...COMPLETE_SCOPE,
        title: "Unit Test 1",
        assessmentType: "INTERNAL_TEST",
        startsAt: "2026-10-05T09:30",
        endsAt: null,
        maximumMarks: 50,
        instructions: "Bring ID",
      });
    }
  });

  it("AFM-08 missing required fields are reported per field", () => {
    const result = validateCreateAssessmentForm(EMPTY_ASSESSMENT_FORM);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toMatchObject({
        programmeId: "Select a programme.",
        batchId: "Select a batch.",
        semesterId: "Select a semester.",
        sectionId: "Select a section.",
        subjectId: "Select a subject.",
        startDate: "Start date is required.",
        startTime: "Start time is required.",
      });
      expect(result.errors.title).toBeTruthy();
      expect(result.errors.assessmentType).toBeTruthy();
      expect(result.errors.maximumMarks).toBeTruthy();
    }
  });

  it("AFM-09 only the seven approved types are accepted", () => {
    const result = validateCreateAssessmentForm(
      validForm({ assessmentType: "VIVA" as AssessmentFormValues["assessmentType"] }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.assessmentType).toBe("Select a valid assessment type.");
  });
});

describe("Maximum marks rules", () => {
  it.each(["0", "-1", "abc", ""])("AFM-10 rejects non-positive or non-numeric %j", (value) => {
    const result = validateCreateAssessmentForm(validForm({ maximumMarks: value }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.maximumMarks).toBe("Maximum marks must be greater than zero.");
  });

  it("AFM-11 rejects more than 1000", () => {
    const result = validateCreateAssessmentForm(validForm({ maximumMarks: "1000.01" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.maximumMarks).toBe("Maximum marks cannot exceed 1000.");
  });

  it("AFM-12 rejects more than two decimal places", () => {
    const result = validateCreateAssessmentForm(validForm({ maximumMarks: "12.345" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.maximumMarks).toBe("Maximum marks can have at most two decimal places.");
    }
  });

  it.each(["0.01", "0.29", "12.5", "1000"])("AFM-13 accepts %j", (value) => {
    expect(validateCreateAssessmentForm(validForm({ maximumMarks: value })).ok).toBe(true);
  });
});

describe("Schedule validation", () => {
  it("AFM-14 end is optional and may equal start", () => {
    expect(validateCreateAssessmentForm(validForm()).ok).toBe(true);
    expect(
      validateCreateAssessmentForm(validForm({ endDate: "2026-10-05", endTime: "09:30" })).ok,
    ).toBe(true);
  });

  it("AFM-15 end before start is rejected on the end field", () => {
    const result = validateCreateAssessmentForm(validForm({ endDate: "2026-10-05", endTime: "09:00" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.endDate).toBe("End time cannot be before the start time.");
  });

  it("AFM-16 a half-filled end is rejected", () => {
    const onlyDate = validateCreateAssessmentForm(validForm({ endDate: "2026-10-05" }));
    const onlyTime = validateCreateAssessmentForm(validForm({ endTime: "10:00" }));
    expect(onlyDate.ok || onlyTime.ok).toBe(false);
    if (!onlyDate.ok) expect(onlyDate.errors.endTime).toMatch(/end time/);
    if (!onlyTime.ok) expect(onlyTime.errors.endDate).toMatch(/end date/);
  });

  it("AFM-17 impossible dates are rejected", () => {
    const result = validateCreateAssessmentForm(validForm({ startDate: "2026-02-30" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.startDate).toBe("Enter a valid date and time.");
  });

  it("AFM-18 date and time helpers round-trip", () => {
    expect(combineAssessmentDateTime("2026-10-05", "09:30")).toBe("2026-10-05T09:30");
    expect(combineAssessmentDateTime("", "")).toBe("");
    expect(splitAssessmentCivilDateTime("2026-10-05T09:30:00")).toEqual({ date: "2026-10-05", time: "09:30" });
  });
});

describe("Draft edit keeps scope immutable", () => {
  it("AFM-19 draft edit output never carries scope fields", () => {
    const result = validateDraftAssessmentForm(ASSESSMENT, validForm({ programmeId: P2, sectionId: SEC2 }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.data).sort()).toEqual(
        ["assessmentType", "endsAt", "id", "instructions", "maximumMarks", "startsAt", "title"].sort(),
      );
      expect(result.data).not.toHaveProperty("programmeId");
      expect(result.data).not.toHaveProperty("sectionId");
    }
  });
});

describe("Reschedule and cancel", () => {
  it("AFM-20 reschedule requires a valid new start and end >= start", () => {
    expect(
      validateRescheduleForm(ASSESSMENT, { startDate: "", startTime: "", endDate: "", endTime: "" }).ok,
    ).toBe(false);
    const inverted = validateRescheduleForm(ASSESSMENT, {
      startDate: "2026-10-06",
      startTime: "10:00",
      endDate: "2026-10-06",
      endTime: "09:00",
    });
    expect(inverted.ok).toBe(false);
    const ok = validateRescheduleForm(ASSESSMENT, {
      startDate: "2026-10-06",
      startTime: "10:00",
      endDate: "",
      endTime: "",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.data).toMatchObject({ id: ASSESSMENT, startsAt: "2026-10-06T10:00", endsAt: null });
  });

  it("AFM-21 cancel requires a reason", () => {
    expect(validateCancelAssessmentForm(ASSESSMENT, "")).toEqual({
      ok: false,
      error: "A cancellation reason is required.",
    });
    expect(validateCancelAssessmentForm(ASSESSMENT, "   ").ok).toBe(false);
    expect(validateCancelAssessmentForm(ASSESSMENT, "ab").ok).toBe(false);
    const ok = validateCancelAssessmentForm(ASSESSMENT, " Exam clash ");
    expect(ok).toEqual({ ok: true, data: { id: ASSESSMENT, cancellationReason: "Exam clash" } });
  });
});
