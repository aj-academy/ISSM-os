import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACADEMIC_ASSESSMENT_ACTION_RULES,
  ACADEMIC_ASSESSMENT_AUDIT_ACTION,
  ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS,
  academicAssessmentActionAllowedForRole,
  assertAcademicAssessmentActionFromStatus,
  assertAcademicAssessmentScopeUnchanged,
  isAcademicAssessmentShownToStudents,
  nextStudentVisibleAt,
  assertCanTransitionAcademicAssessment,
  assertCancellationReasonForStatus,
  canTransitionAcademicAssessment,
  isAcademicAssessmentStatus,
  isAcademicAssessmentType,
  isAcademicAssessmentVisibleToStudent,
  isAcademicAssessmentVisibleToStudentStatus,
  isTerminalAcademicAssessmentStatus,
  type StudentAssessmentViewer,
} from "@/lib/academic/assessment-lifecycle";
import { AppError } from "@/lib/errors/app-error";
import {
  ACADEMIC_ASSESSMENT_ACTIONS,
  ACADEMIC_ASSESSMENT_AUDIT_ACTIONS,
  ACADEMIC_ASSESSMENT_IMMUTABLE_SCOPE_FIELDS,
  ACADEMIC_ASSESSMENT_STATUSES,
  ACADEMIC_ASSESSMENT_TYPES,
  type AcademicAssessmentStatus,
} from "@/types/academic-assessments";

describe("academic assessment types", () => {
  it("is exactly the approved fixed list", () => {
    expect([...ACADEMIC_ASSESSMENT_TYPES]).toEqual([
      "INTERNAL_TEST",
      "ASSIGNMENT",
      "QUIZ",
      "PRACTICAL",
      "PROJECT",
      "MODEL_EXAM",
      "SEMESTER_EXAM",
    ]);
  });

  it("recognises only listed types", () => {
    for (const type of ACADEMIC_ASSESSMENT_TYPES) {
      expect(isAcademicAssessmentType(type)).toBe(true);
    }
    expect(isAcademicAssessmentType("APTITUDE")).toBe(false);
    expect(isAcademicAssessmentType("quiz")).toBe(false);
    expect(isAcademicAssessmentType(null)).toBe(false);
  });
});

describe("academic assessment statuses", () => {
  it("is exactly DRAFT, SCHEDULED, COMPLETED, CANCELLED", () => {
    expect([...ACADEMIC_ASSESSMENT_STATUSES]).toEqual(["DRAFT", "SCHEDULED", "COMPLETED", "CANCELLED"]);
  });

  it("does not include Marks or unapproved statuses", () => {
    for (const status of ["PUBLISHED", "IN_PROGRESS", "ARCHIVED", "RESULTS_DRAFT", "RESULTS_PUBLISHED"]) {
      expect(isAcademicAssessmentStatus(status)).toBe(false);
    }
  });
});

describe("academic assessment lifecycle transitions", () => {
  it.each([
    ["DRAFT", "SCHEDULED"],
    ["DRAFT", "CANCELLED"],
    ["SCHEDULED", "COMPLETED"],
    ["SCHEDULED", "CANCELLED"],
    ["SCHEDULED", "SCHEDULED"],
  ] as const)("allows %s -> %s", (from, to) => {
    expect(canTransitionAcademicAssessment(from, to)).toBe(true);
  });

  it.each(ACADEMIC_ASSESSMENT_STATUSES.map((to) => [to]))("denies COMPLETED -> %s", (to) => {
    expect(canTransitionAcademicAssessment("COMPLETED", to)).toBe(false);
    expect(() => assertCanTransitionAcademicAssessment("COMPLETED", to, { cancellationReason: "x" })).toThrow(
      AppError,
    );
  });

  it.each(ACADEMIC_ASSESSMENT_STATUSES.map((to) => [to]))("denies CANCELLED -> %s", (to) => {
    expect(canTransitionAcademicAssessment("CANCELLED", to)).toBe(false);
  });

  it("denies DRAFT -> COMPLETED", () => {
    expect(canTransitionAcademicAssessment("DRAFT", "COMPLETED")).toBe(false);
    expect(() => assertCanTransitionAcademicAssessment("DRAFT", "COMPLETED")).toThrow(AppError);
  });

  it("denies DRAFT -> DRAFT as a status transition (draft edits are UPDATE_DRAFT)", () => {
    expect(canTransitionAcademicAssessment("DRAFT", "DRAFT")).toBe(false);
  });

  it("rejects invalid status strings", () => {
    expect(canTransitionAcademicAssessment("DRAFT", "PUBLISHED")).toBe(false);
    expect(canTransitionAcademicAssessment("draft", "SCHEDULED")).toBe(false);
    expect(() => assertCanTransitionAcademicAssessment("DRAFT", "PUBLISHED")).toThrow(AppError);
    expect(() => assertCanTransitionAcademicAssessment(undefined, "SCHEDULED")).toThrow(AppError);
  });

  it("marks only COMPLETED and CANCELLED as final", () => {
    const terminal = ACADEMIC_ASSESSMENT_STATUSES.filter((status) =>
      isTerminalAcademicAssessmentStatus(status),
    );
    expect(terminal).toEqual(["COMPLETED", "CANCELLED"]);
    expect(ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS.COMPLETED).toEqual([]);
    expect(ALLOWED_ACADEMIC_ASSESSMENT_TRANSITIONS.CANCELLED).toEqual([]);
  });
});

describe("cancellation reason", () => {
  it("requires a reason to cancel", () => {
    expect(() => assertCanTransitionAcademicAssessment("SCHEDULED", "CANCELLED")).toThrow(AppError);
    expect(() =>
      assertCanTransitionAcademicAssessment("DRAFT", "CANCELLED", { cancellationReason: "   " }),
    ).toThrow(AppError);
    expect(
      assertCanTransitionAcademicAssessment("SCHEDULED", "CANCELLED", { cancellationReason: " Venue lost " }),
    ).toBe("Venue lost");
  });

  it("forbids a reason on non-cancelled statuses", () => {
    const nonCancelled: AcademicAssessmentStatus[] = ["DRAFT", "SCHEDULED", "COMPLETED"];
    for (const status of nonCancelled) {
      expect(() => assertCancellationReasonForStatus(status, "reason")).toThrow(AppError);
      expect(assertCancellationReasonForStatus(status, null)).toBeNull();
    }
  });
});

describe("assessment actions", () => {
  it("maps every action to its approved audit action", () => {
    expect(ACADEMIC_ASSESSMENT_AUDIT_ACTION).toEqual({
      CREATE: "ASSESSMENT_CREATE",
      UPDATE_DRAFT: "ASSESSMENT_UPDATE",
      SCHEDULE: "ASSESSMENT_SCHEDULE",
      RESCHEDULE: "ASSESSMENT_RESCHEDULE",
      COMPLETE: "ASSESSMENT_COMPLETE",
      CANCEL: "ASSESSMENT_CANCEL",
    });
    expect(new Set(Object.values(ACADEMIC_ASSESSMENT_AUDIT_ACTION))).toEqual(
      new Set(ACADEMIC_ASSESSMENT_AUDIT_ACTIONS),
    );
  });

  it("keeps every action rule consistent with the transition table", () => {
    for (const action of ACADEMIC_ASSESSMENT_ACTIONS) {
      const rule = ACADEMIC_ASSESSMENT_ACTION_RULES[action];
      for (const from of rule.from) {
        if (action === "UPDATE_DRAFT") continue;
        expect(canTransitionAcademicAssessment(from, rule.to)).toBe(true);
      }
    }
  });

  it("creates assessments as DRAFT", () => {
    expect(assertAcademicAssessmentActionFromStatus("CREATE", undefined)).toBe("DRAFT");
  });

  it("allows draft edits only on DRAFT", () => {
    expect(assertAcademicAssessmentActionFromStatus("UPDATE_DRAFT", "DRAFT")).toBe("DRAFT");
    for (const status of ["SCHEDULED", "COMPLETED", "CANCELLED"]) {
      expect(() => assertAcademicAssessmentActionFromStatus("UPDATE_DRAFT", status)).toThrow(AppError);
    }
  });

  it("allows reschedule / postpone only while SCHEDULED", () => {
    expect(assertAcademicAssessmentActionFromStatus("RESCHEDULE", "SCHEDULED")).toBe("SCHEDULED");
    for (const status of ["DRAFT", "COMPLETED", "CANCELLED"]) {
      expect(() => assertAcademicAssessmentActionFromStatus("RESCHEDULE", status)).toThrow(AppError);
    }
  });

  it("does not allow any action on a COMPLETED or CANCELLED assessment", () => {
    for (const action of ACADEMIC_ASSESSMENT_ACTIONS.filter((value) => value !== "CREATE")) {
      expect(() => assertAcademicAssessmentActionFromStatus(action, "COMPLETED")).toThrow(AppError);
      expect(() => assertAcademicAssessmentActionFromStatus(action, "CANCELLED")).toThrow(AppError);
    }
  });

  it("rejects unknown current statuses", () => {
    expect(() => assertAcademicAssessmentActionFromStatus("SCHEDULE", "PUBLISHED")).toThrow(AppError);
  });

  it("lets Admin and Coordinator cancel but not Faculty", () => {
    expect(academicAssessmentActionAllowedForRole("CANCEL", "ACADEMIC_ADMIN")).toBe(true);
    expect(academicAssessmentActionAllowedForRole("CANCEL", "FACULTY_COORDINATOR")).toBe(true);
    expect(academicAssessmentActionAllowedForRole("CANCEL", "FACULTY")).toBe(false);
  });

  it("lets all three roles create, edit drafts, schedule, reschedule and complete", () => {
    for (const action of ["CREATE", "UPDATE_DRAFT", "SCHEDULE", "RESCHEDULE", "COMPLETE"] as const) {
      for (const role of ["ACADEMIC_ADMIN", "FACULTY_COORDINATOR", "FACULTY"] as const) {
        expect(academicAssessmentActionAllowedForRole(action, role)).toBe(true);
      }
    }
  });
});

describe("student visibility", () => {
  const VISIBLE_AT = "2026-10-01T04:00:00.000Z";
  const assessment = {
    institution_id: "inst-a",
    programme_id: "prog-1",
    batch_id: "batch-1",
    semester_id: "sem-1",
    section_id: "sec-1",
    status: "SCHEDULED" as AcademicAssessmentStatus,
    student_visible_at: VISIBLE_AT as string | null,
  };
  const viewer: StudentAssessmentViewer = {
    institution_id: "inst-a",
    programme_id: "prog-1",
    batch_id: "batch-1",
    semester_id: "sem-1",
    section_id: "sec-1",
    enrolment_status: "ACTIVE",
    student_profile_status: "ACTIVE",
  };

  it("hides DRAFT and shows SCHEDULED, COMPLETED, CANCELLED", () => {
    expect(isAcademicAssessmentVisibleToStudentStatus("DRAFT")).toBe(false);
    for (const status of ["SCHEDULED", "COMPLETED", "CANCELLED"] as const) {
      expect(isAcademicAssessmentVisibleToStudent({ ...assessment, status }, viewer)).toBe(true);
    }
    expect(isAcademicAssessmentVisibleToStudent({ ...assessment, status: "DRAFT" }, viewer)).toBe(false);
  });

  it("hides a DRAFT even if student_visible_at were somehow set", () => {
    expect(isAcademicAssessmentShownToStudents({ status: "DRAFT", student_visible_at: VISIBLE_AT })).toBe(false);
  });

  it("hides a draft cancelled before it was ever scheduled", () => {
    expect(
      isAcademicAssessmentVisibleToStudent({ ...assessment, status: "CANCELLED", student_visible_at: null }, viewer),
    ).toBe(false);
  });

  it("shows an assessment that was scheduled and then cancelled", () => {
    expect(
      isAcademicAssessmentVisibleToStudent({ ...assessment, status: "CANCELLED", student_visible_at: VISIBLE_AT }, viewer),
    ).toBe(true);
  });

  it("shows SCHEDULED and COMPLETED assessments once visible", () => {
    expect(isAcademicAssessmentVisibleToStudent({ ...assessment, status: "SCHEDULED" }, viewer)).toBe(true);
    expect(isAcademicAssessmentVisibleToStudent({ ...assessment, status: "COMPLETED" }, viewer)).toBe(true);
  });

  it("stamps student_visible_at only on the first DRAFT -> SCHEDULED", () => {
    const now = "2026-10-02T00:00:00.000Z";
    expect(nextStudentVisibleAt("CREATE", null, now)).toBeNull();
    expect(nextStudentVisibleAt("UPDATE_DRAFT", null, now)).toBeNull();
    expect(nextStudentVisibleAt("CANCEL", null, now)).toBeNull();
    expect(nextStudentVisibleAt("SCHEDULE", null, now)).toBe(now);
    expect(nextStudentVisibleAt("RESCHEDULE", VISIBLE_AT, now)).toBe(VISIBLE_AT);
    expect(nextStudentVisibleAt("COMPLETE", VISIBLE_AT, now)).toBe(VISIBLE_AT);
    expect(nextStudentVisibleAt("CANCEL", VISIBLE_AT, now)).toBe(VISIBLE_AT);
  });

  it("requires an ACTIVE enrolment and ACTIVE student profile", () => {
    expect(isAcademicAssessmentVisibleToStudent(assessment, { ...viewer, enrolment_status: "CLOSED" })).toBe(false);
    expect(
      isAcademicAssessmentVisibleToStudent(assessment, { ...viewer, student_profile_status: "INACTIVE" }),
    ).toBe(false);
  });

  it.each(["institution_id", "programme_id", "batch_id", "semester_id", "section_id"] as const)(
    "denies a mismatched %s",
    (field) => {
      expect(isAcademicAssessmentVisibleToStudent(assessment, { ...viewer, [field]: "other" })).toBe(false);
    },
  );
});

describe("immutable academic scope", () => {
  const existing = {
    institution_id: "inst-a",
    programme_id: "prog-1",
    batch_id: "batch-1",
    semester_id: "sem-1",
    section_id: "sec-1",
    subject_id: "subject-a",
  };

  it("lists exactly the six scope fields", () => {
    expect([...ACADEMIC_ASSESSMENT_IMMUTABLE_SCOPE_FIELDS]).toEqual([
      "institution_id",
      "programme_id",
      "batch_id",
      "semester_id",
      "section_id",
      "subject_id",
    ]);
  });

  it("accepts an update that does not touch scope or repeats it unchanged", () => {
    expect(() => assertAcademicAssessmentScopeUnchanged(existing, {})).not.toThrow();
    expect(() => assertAcademicAssessmentScopeUnchanged(existing, { ...existing })).not.toThrow();
  });

  it.each(ACADEMIC_ASSESSMENT_IMMUTABLE_SCOPE_FIELDS.map((field) => [field]))(
    "rejects a change to %s",
    (field) => {
      expect(() => assertAcademicAssessmentScopeUnchanged(existing, { [field]: "changed" })).toThrow(AppError);
    },
  );
});

describe("Phase A scope guard", () => {
  const read = (relative: string) => readFileSync(path.join(process.cwd(), relative), "utf8");

  it("assessment types and validation carry no Marks / result fields", () => {
    for (const file of [
      "src/types/academic-assessments.ts",
      "src/lib/validation/academic-assessments.ts",
      "src/lib/academic/assessment-lifecycle.ts",
    ]) {
      expect(read(file)).not.toMatch(/\b(score|grade|gpa|cgpa|pass_?mark|passMark|result_status|weightage)\b/i);
    }
  });
});
