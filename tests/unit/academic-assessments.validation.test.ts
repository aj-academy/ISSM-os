import { describe, expect, it } from "vitest";
import {
  assessmentCivilDateFromCivilDateTime,
  assessmentCivilDateFromInstant,
  isAssessmentCivilDateTime,
  isAssessmentEndBeforeStart,
  toAssessmentInstants,
} from "@/lib/academic/assessment-schedule";
import { AppError } from "@/lib/errors/app-error";
import {
  cancelAcademicAssessmentSchema,
  completeAcademicAssessmentSchema,
  createAcademicAssessmentSchema,
  rescheduleAcademicAssessmentSchema,
  scheduleAcademicAssessmentSchema,
  updateDraftAcademicAssessmentSchema,
} from "@/lib/validation/academic-assessments";

const ID = "11111111-1111-4111-8111-111111111111";

function validCreate(overrides: Record<string, unknown> = {}) {
  return {
    programmeId: ID,
    batchId: ID,
    semesterId: ID,
    sectionId: ID,
    subjectId: ID,
    title: "  Internal Test 1  ",
    assessmentType: "INTERNAL_TEST",
    startsAt: "2026-10-05T09:30",
    endsAt: "2026-10-05T11:00",
    maximumMarks: "50",
    instructions: "  Bring calculators.  ",
    ...overrides,
  };
}

describe("createAcademicAssessmentSchema", () => {
  it("accepts and normalises a valid assessment", () => {
    const parsed = createAcademicAssessmentSchema.parse(validCreate());
    expect(parsed.title).toBe("Internal Test 1");
    expect(parsed.maximumMarks).toBe(50);
    expect(parsed.instructions).toBe("Bring calculators.");
    expect(parsed.endsAt).toBe("2026-10-05T11:00");
  });

  it("allows an optional end time and optional instructions", () => {
    const parsed = createAcademicAssessmentSchema.parse(validCreate({ endsAt: "", instructions: "" }));
    expect(parsed.endsAt).toBeNull();
    expect(parsed.instructions).toBeNull();
  });

  it.each(["programmeId", "batchId", "semesterId", "sectionId", "subjectId"])(
    "rejects a malformed %s",
    (field) => {
      expect(createAcademicAssessmentSchema.safeParse(validCreate({ [field]: "MBA" })).success).toBe(false);
    },
  );

  it("rejects an unknown assessment type", () => {
    expect(createAcademicAssessmentSchema.safeParse(validCreate({ assessmentType: "APTITUDE" })).success).toBe(
      false,
    );
  });

  it("rejects a blank or oversized title", () => {
    expect(createAcademicAssessmentSchema.safeParse(validCreate({ title: " " })).success).toBe(false);
    expect(createAcademicAssessmentSchema.safeParse(validCreate({ title: "x".repeat(161) })).success).toBe(false);
  });

  it.each([0, -5, "abc", "", "1000.5", 1000.01, "12.345", Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid maximum marks %s",
    (value) => {
      expect(createAcademicAssessmentSchema.safeParse(validCreate({ maximumMarks: value })).success).toBe(false);
    },
  );

  it.each([1000.01, 1001, "1500"])("rejects maximum marks above 1000 (%s)", (value) => {
    const result = createAcademicAssessmentSchema.safeParse(validCreate({ maximumMarks: value }));
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path[0] === "maximumMarks")).toBe(true);
  });

  it.each([12.345, "99.999", 0.001])("rejects maximum marks with more than two decimals (%s)", (value) => {
    const result = createAcademicAssessmentSchema.safeParse(validCreate({ maximumMarks: value }));
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((issue) => issue.path[0] === "maximumMarks")).toBe(true);
  });

  it.each([1, "100", 12.5, "0.25", 0.29, 0.01, 999.99, 1000])("accepts maximum marks %s", (value) => {
    expect(createAcademicAssessmentSchema.safeParse(validCreate({ maximumMarks: value })).success).toBe(true);
  });

  it("rejects a missing or malformed start time", () => {
    expect(createAcademicAssessmentSchema.safeParse(validCreate({ startsAt: "" })).success).toBe(false);
    expect(createAcademicAssessmentSchema.safeParse(validCreate({ startsAt: "2026-02-30T09:00" })).success).toBe(
      false,
    );
    expect(createAcademicAssessmentSchema.safeParse(validCreate({ startsAt: "2026-10-05T24:00" })).success).toBe(
      false,
    );
    expect(
      createAcademicAssessmentSchema.safeParse(validCreate({ startsAt: "2026-10-05T09:30:00Z" })).success,
    ).toBe(false);
  });

  it("rejects an end time before the start time", () => {
    const result = createAcademicAssessmentSchema.safeParse(validCreate({ endsAt: "2026-10-05T09:00" }));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["endsAt"]);
  });

  it("allows an end time equal to the start time", () => {
    expect(
      createAcademicAssessmentSchema.safeParse(validCreate({ endsAt: "2026-10-05T09:30" })).success,
    ).toBe(true);
  });

  it("does not accept an institution id from the caller", () => {
    const parsed = createAcademicAssessmentSchema.parse(validCreate({ institutionId: ID }));
    expect(parsed).not.toHaveProperty("institutionId");
  });

  it("rejects oversized instructions", () => {
    expect(
      createAcademicAssessmentSchema.safeParse(validCreate({ instructions: "x".repeat(4001) })).success,
    ).toBe(false);
  });
});

describe("other assessment schemas", () => {
  const scopeKeys = [
    "institutionId",
    "programmeId",
    "batchId",
    "semesterId",
    "sectionId",
    "subjectId",
    "institution_id",
    "programme_id",
    "batch_id",
    "semester_id",
    "section_id",
    "subject_id",
  ];
  const scopeAttempt = Object.fromEntries(scopeKeys.map((key) => [key, ID]));

  it("update draft cannot carry any academic scope field", () => {
    const parsed = updateDraftAcademicAssessmentSchema.parse({ id: ID, ...validCreate(), ...scopeAttempt });
    for (const key of scopeKeys) {
      expect(parsed).not.toHaveProperty(key);
    }
    expect(Object.keys(updateDraftAcademicAssessmentSchema.shape).sort()).toEqual(
      ["assessmentType", "endsAt", "id", "instructions", "maximumMarks", "startsAt", "title"].sort(),
    );
  });

  it("reschedule cannot carry any academic scope field", () => {
    const parsed = rescheduleAcademicAssessmentSchema.parse({
      id: ID,
      startsAt: "2026-10-07T10:00",
      ...scopeAttempt,
    });
    for (const key of scopeKeys) {
      expect(parsed).not.toHaveProperty(key);
    }
  });

  it("schedule / complete need only a valid id", () => {
    expect(scheduleAcademicAssessmentSchema.safeParse({ id: ID }).success).toBe(true);
    expect(completeAcademicAssessmentSchema.safeParse({ id: "nope" }).success).toBe(false);
  });

  it("reschedule validates the new schedule", () => {
    expect(
      rescheduleAcademicAssessmentSchema.safeParse({ id: ID, startsAt: "2026-10-07T10:00", endsAt: null }).success,
    ).toBe(true);
    expect(
      rescheduleAcademicAssessmentSchema.safeParse({
        id: ID,
        startsAt: "2026-10-07T10:00",
        endsAt: "2026-10-07T09:00",
      }).success,
    ).toBe(false);
  });

  it("cancel requires a non-blank reason", () => {
    expect(cancelAcademicAssessmentSchema.safeParse({ id: ID, cancellationReason: "  " }).success).toBe(false);
    expect(cancelAcademicAssessmentSchema.parse({ id: ID, cancellationReason: " Exam board moved it " })).toEqual({
      id: ID,
      cancellationReason: "Exam board moved it",
    });
  });
});

describe("assessment schedule helpers", () => {
  it("validates institution-local civil date-times", () => {
    expect(isAssessmentCivilDateTime("2026-10-05T09:30")).toBe(true);
    expect(isAssessmentCivilDateTime("2026-10-05T09:30:45")).toBe(true);
    expect(isAssessmentCivilDateTime("2026-10-05")).toBe(false);
    expect(isAssessmentCivilDateTime("2026-10-05T09:60")).toBe(false);
  });

  it("derives the faculty authorization date from the local start", () => {
    expect(assessmentCivilDateFromCivilDateTime("2026-10-05T23:30")).toBe("2026-10-05");
  });

  it("compares with and without seconds", () => {
    expect(isAssessmentEndBeforeStart("2026-10-05T09:30", "2026-10-05T09:29:59")).toBe(true);
    expect(isAssessmentEndBeforeStart("2026-10-05T09:30", "2026-10-05T09:30:00")).toBe(false);
    expect(isAssessmentEndBeforeStart("2026-10-05T09:30", null)).toBe(false);
  });

  it("converts local schedule to UTC in the institution timezone", () => {
    expect(toAssessmentInstants({ startsAt: "2026-10-05T09:30", endsAt: null }, "Asia/Kolkata")).toEqual({
      startsAt: "2026-10-05T04:00:00.000Z",
      endsAt: null,
    });
  });

  it("reads the local civil date back from a stored instant", () => {
    expect(assessmentCivilDateFromInstant("2026-10-04T19:00:00.000Z", "Asia/Kolkata")).toBe("2026-10-05");
  });

  it("fails closed without a valid institution timezone", () => {
    expect(() => toAssessmentInstants({ startsAt: "2026-10-05T09:30", endsAt: null }, null)).toThrow(AppError);
    expect(() => assessmentCivilDateFromInstant("2026-10-04T19:00:00.000Z", "Not/AZone")).toThrow(AppError);
  });

  it("rejects end before start at conversion time too", () => {
    expect(() =>
      toAssessmentInstants({ startsAt: "2026-10-05T09:30", endsAt: "2026-10-05T09:00" }, "Asia/Kolkata"),
    ).toThrow(AppError);
  });
});
