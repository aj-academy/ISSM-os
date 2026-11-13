import { describe, expect, it } from "vitest";
import {
  previewQuestionImport,
  questionImportCsvTemplate,
  scoreObjectiveAnswers,
  validateCreateQuestionDraft,
  validateGoogleFormsUrl,
} from "@/lib/academic/assessment-question-import";

describe("academic question import", () => {
  it("builds a CSV template with the supported columns", () => {
    const csv = questionImportCsvTemplate();
    expect(csv).toContain("question_type");
    expect(csv).toContain("correct_answer");
    expect(csv).toContain("SINGLE_CHOICE");
  });

  it("imports a valid single-choice row and rejects a bad answer key", () => {
    const valid = previewQuestionImport([
      {
        question_id: "Q1",
        question_type: "SINGLE_CHOICE",
        question_text: "What is 2 + 2?",
        option_a: "3",
        option_b: "4",
        option_c: "5",
        option_d: "6",
        correct_answer: "B",
        marks: "1",
        explanation: "Four.",
      },
    ]);
    expect(valid.issues).toEqual([]);
    expect(valid.questions).toHaveLength(1);
    expect(valid.questions[0]?.correct_answer).toEqual(["4"]);
    expect(valid.totalMarks).toBe(1);

    const invalid = previewQuestionImport([
      {
        question_type: "SINGLE_CHOICE",
        question_text: "Broken",
        option_a: "3",
        option_b: "4",
        option_c: "",
        option_d: "",
        correct_answer: "Z",
        marks: "1",
      },
    ]);
    expect(invalid.questions).toHaveLength(0);
    expect(invalid.issues.length).toBeGreaterThan(0);
  });

  it("flags duplicate question ids", () => {
    const row = {
      question_id: "Q1",
      question_type: "NUMBER",
      question_text: "Count",
      option_a: "",
      option_b: "",
      option_c: "",
      option_d: "",
      correct_answer: "2",
      marks: "2",
    };
    const preview = previewQuestionImport([row, { ...row, question_text: "Count again" }]);
    expect(preview.duplicateIds).toContain("Q1");
  });

  it("accepts Google Forms hosts and rejects javascript or non-forms URLs", () => {
    expect(validateGoogleFormsUrl("https://docs.google.com/forms/d/abc/viewform").ok).toBe(true);
    expect(validateGoogleFormsUrl("https://forms.gle/abc").ok).toBe(true);
    expect(validateGoogleFormsUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateGoogleFormsUrl("http://docs.google.com/forms/d/abc").ok).toBe(false);
    expect(validateGoogleFormsUrl("https://example.com/forms/1").ok).toBe(false);
  });

  it("blocks scheduling until a question source is valid and marks reconcile", () => {
    expect(
      validateCreateQuestionDraft(
        {
          method: "native",
          questions: [],
          googleFormUrl: "",
          pdfFileName: null,
          importIssueCount: 0,
        },
        "schedule",
        10,
      ),
    ).toMatch(/at least one question/i);
    expect(
      validateCreateQuestionDraft(
        {
          method: "google",
          questions: [],
          googleFormUrl: "javascript:alert(1)",
          pdfFileName: null,
          importIssueCount: 0,
        },
        "draft",
        10,
      ),
    ).toBeTruthy();
    expect(
      validateCreateQuestionDraft(
        {
          method: "native",
          questions: [
            {
              question_type: "SINGLE_CHOICE",
              prompt: "Sum",
              options: ["3", "4"],
              correct_answer: ["4"],
              marks: 2,
            },
          ],
          googleFormUrl: "",
          pdfFileName: null,
          importIssueCount: 0,
        },
        "schedule",
        10,
      ),
    ).toMatch(/Question marks total 2/);
  });

  it("scores objective answers and leaves descriptive items for manual marking", () => {
    const scored = scoreObjectiveAnswers(
      [
        {
          question_type: "SINGLE_CHOICE",
          prompt: "Sum",
          options: ["3", "4"],
          correct_answer: ["4"],
          marks: 2,
        },
        {
          question_type: "SHORT_TEXT",
          difficulty: "DESCRIPTIVE",
          prompt: "Explain",
          correct_answer: [],
          marks: 5,
        },
      ],
      { 0: "4", 1: "because" },
    );
    expect(scored.obtained).toBe(2);
    expect(scored.maximum).toBe(7);
    expect(scored.pendingManual).toBe(1);
  });
});
