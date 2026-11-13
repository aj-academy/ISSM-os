import { describe, expect, it, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  questionsReadyToSave,
  validateAcademicAssessmentQuestionPayload,
  type AcademicAssessmentQuestion,
} from "@/lib/academic/assessment-questions";
import { isLocalDemoPreviewEnabled } from "@/lib/academic/local-demo";
import { assessmentBuildHref, ADMIN_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const sampleMcq = (): AcademicAssessmentQuestion => ({
  question_type: "SINGLE_CHOICE",
  prompt: "What is 2+2?",
  options: ["3", "4", "5"],
  correct_answer: ["4"],
  marks: 1,
  negative_marks: 0,
});

describe("academic assessment question payload validation", () => {
  it("keeps prompted rows and assigns sort_order", () => {
    const ready = questionsReadyToSave([
      sampleMcq(),
      { ...sampleMcq(), prompt: "  " },
      { ...sampleMcq(), prompt: " Name the capital ", options: ["A", "B"], correct_answer: ["A"] },
    ]);
    expect(ready).toHaveLength(2);
    expect(ready[0]?.sort_order).toBe(0);
    expect(ready[1]?.prompt).toBe("Name the capital");
    expect(ready[1]?.sort_order).toBe(1);
  });

  it("accepts a valid single-choice payload", () => {
    const result = validateAcademicAssessmentQuestionPayload([sampleMcq()]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.questions[0]?.prompt).toBe("What is 2+2?");
  });

  it("rejects single-choice without a matching key", () => {
    const result = validateAcademicAssessmentQuestionPayload([
      { ...sampleMcq(), correct_answer: ["9"] },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/correct answer/i);
  });

  it("rejects multiple-choice with fewer than two options", () => {
    const result = validateAcademicAssessmentQuestionPayload([
      {
        question_type: "MULTIPLE_CHOICE",
        prompt: "Pick all",
        options: ["Only"],
        correct_answer: ["Only"],
      },
    ]);
    expect(result.ok).toBe(false);
  });

  it("clears answer keys for descriptive items", () => {
    const result = validateAcademicAssessmentQuestionPayload([
      {
        question_type: "SHORT_TEXT",
        difficulty: "DESCRIPTIVE",
        prompt: "Explain recursion",
        options: [],
        correct_answer: ["should-clear"],
      },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.questions[0]?.correct_answer).toEqual([]);
      expect(result.questions[0]?.question_type).toBe("SHORT_TEXT");
    }
  });
});

describe("local demo preview gate", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("is false in production even with ISSM_LOCAL_DEMO=1", () => {
    Object.assign(process.env, {
      NODE_ENV: "production",
      ISSM_LOCAL_DEMO: "1",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    });
    expect(isLocalDemoPreviewEnabled()).toBe(false);
  });

  it("is true for ISSM_LOCAL_DEMO=1 outside production", () => {
    Object.assign(process.env, {
      NODE_ENV: "development",
      ISSM_LOCAL_DEMO: "1",
      NEXT_PUBLIC_APP_URL: "https://qa.example.com",
    });
    expect(isLocalDemoPreviewEnabled()).toBe(true);
  });

  it("is true for localhost app URL outside production", () => {
    Object.assign(process.env, {
      NODE_ENV: "test",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    });
    delete process.env.ISSM_LOCAL_DEMO;
    expect(isLocalDemoPreviewEnabled()).toBe(true);
  });
});

describe("academic question builder presence", () => {
  it("wires Assessment Center create → build href and draft builder", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(assessmentBuildHref(ADMIN_ASSESSMENTS_PATH, id)).toBe(
      `${ADMIN_ASSESSMENTS_PATH}/${id}?mode=edit&step=build`,
    );

    const views = read("src/components/academic-assessments/assessment-views.tsx");
    expect(views).toContain("AcademicQuestionBuilder");
    expect(views).toContain("assessmentBuildHref");
    expect(views).toContain("data-assessment-center");

    const builder = read("src/components/academic-assessments/academic-question-builder.tsx");
    expect(builder).toContain("data-academic-question-builder");
    expect(builder).toContain("Add question");
    expect(builder).toContain("Save questions");
    expect(builder).toContain("Remove question");
    expect(builder).toContain("saveAcademicAssessmentQuestionsAction");

    const form = read("src/components/academic-assessments/academic-assessment-form.tsx");
    expect(form).toContain("assessmentBuildHref");

    const migration = read("supabase/migrations/20261113010000_academic_assessment_questions.sql");
    expect(migration).toContain("academic_assessment_questions");
    expect(migration).toContain("not applied to shared QA");

    const service = read("src/server/services/academic-assessments/questions.ts");
    expect(service).toContain("data");
    expect(service).toContain("local-demo");
    expect(service).toContain("academic-assessment-questions.json");
    expect(service).not.toContain("storage.from");
  });
});
