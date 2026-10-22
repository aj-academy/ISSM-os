import { describe, expect, it } from "vitest";
import {
  applyQuestionKind,
  candidateAssessmentStatus,
  isOfficialPass,
  questionKindOf,
  summarizeAssessmentCenter,
  type AssessmentAttemptSnapshot,
  type AssessmentTestSnapshot,
} from "@/lib/admissions/assessment-center";
import {
  buildHtmlAssessmentDocument,
  htmlAssessmentPublishErrors,
  isHtmlExamMessage,
  officialHtmlResult,
  parseHtmlExamSubmission,
} from "@/lib/admissions/html-assessment";

const test = (overrides: Partial<AssessmentTestSnapshot> = {}): AssessmentTestSnapshot => ({
  id: "t1",
  code: "MET-1",
  title: "MET",
  status: "PUBLISHED",
  duration_minutes: 60,
  pass_mark: 40,
  delivery_mode: "NATIVE",
  max_marks: 10,
  ...overrides,
});

const attempt = (overrides: Partial<AssessmentAttemptSnapshot> = {}): AssessmentAttemptSnapshot => ({
  id: "a1",
  met_test_id: "t1",
  application_id: "app-1",
  status: "SUBMITTED",
  result: "PASS",
  score_verification: "SERVER",
  ...overrides,
});

describe("assessment center stats", () => {
  it("counts live tests and ignores unverified HTML passes", () => {
    const stats = summarizeAssessmentCenter(
      [test(), test({ id: "t2", status: "DRAFT" }), test({ id: "t3", status: "ARCHIVED" })],
      [
        attempt(),
        attempt({
          id: "a2",
          application_id: "app-2",
          status: "PENDING_REVIEW",
          result: "PASS",
          score_verification: "UNVERIFIED",
        }),
        attempt({ id: "a3", application_id: "app-3", status: "SCHEDULED", result: null }),
        attempt({ id: "a4", application_id: "app-4", status: "SUBMITTED", result: "FAIL" }),
      ],
    );
    expect(stats).toEqual({
      total: 2,
      active: 1,
      assigned: 4,
      completed: 3,
      pendingAttempts: 1,
      pendingEvaluations: 1,
      passed: 1,
      failed: 1,
    });
    expect(
      isOfficialPass(
        attempt({ status: "PENDING_REVIEW", result: "PASS", score_verification: "UNVERIFIED" }),
      ),
    ).toBe(false);
  });
});

describe("question kinds", () => {
  it("maps the seven builder kinds onto the existing MET question types", () => {
    expect(applyQuestionKind({ question_type: "SHORT_TEXT" }, "TRUE_FALSE").question_type).toBe(
      "SINGLE_CHOICE",
    );
    expect(applyQuestionKind({ question_type: "SINGLE_CHOICE" }, "DESCRIPTIVE")).toMatchObject({
      question_type: "SHORT_TEXT",
      difficulty: "DESCRIPTIVE",
      correct_answer: [],
    });
    expect(applyQuestionKind({ question_type: "SINGLE_CHOICE", difficulty: null }, "SHORT_ANSWER").difficulty).toBe(
      "SHORT_ANSWER",
    );
    expect(questionKindOf({ question_type: "NUMBER", difficulty: null })).toBe("NUMERICAL");
    expect(questionKindOf({ question_type: "SINGLE_CHOICE", difficulty: "LOGICAL" })).toBe("LOGICAL");
  });
});

describe("candidate visibility", () => {
  it("exposes status labels only", () => {
    expect(candidateAssessmentStatus("SUBMITTED")).toBe("Submitted Successfully");
    expect(candidateAssessmentStatus("PENDING_REVIEW")).toBe("Under Review");
    expect(candidateAssessmentStatus("IN_PROGRESS")).not.toMatch(/pass|fail|score/i);
  });
});

describe("custom HTML assessment contract", () => {
  it("requires the submit call and rejects external frames", () => {
    expect(htmlAssessmentPublishErrors("<p>Hello</p>")).toContain(
      "The HTML must call ISSMExam.submit(...) when the test is completed.",
    );
    expect(htmlAssessmentPublishErrors('<iframe src="https://evil.test"></iframe> ISSMExam.submit()')).toEqual(
      expect.arrayContaining(["Frames, objects, and base URLs are not allowed."]),
    );
    expect(htmlAssessmentPublishErrors("<button onclick=\"ISSMExam.submit({answers:[]})\">Done</button>")).toEqual(
      [],
    );
  });

  it("builds a document that does not include a token and does not trust the client score", () => {
    const document = buildHtmlAssessmentDocument("<p>Exam</p><script>ISSMExam.submit({score:100})</script>");
    expect(document).toContain("issm-exam");
    expect(document).toContain("default-src 'none'");
    expect(document).not.toContain("token");
    expect(officialHtmlResult()).toBeNull();
  });

  it("accepts a bounded payload and rejects a forged pass field as an official result", () => {
    const parsed = parseHtmlExamSubmission({
      answers: [{ id: "q1", value: "A" }],
      score: 99,
      maxMarks: 100,
      durationSeconds: 30,
      completedAt: "2026-10-22T10:00:00Z",
      result: "PASS",
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.score).toBe(99);
      expect("result" in parsed.value).toBe(false);
    }
    expect(isHtmlExamMessage({ source: "issm-exam", version: 1, type: "submit", payload: {} })).toBe(true);
    expect(isHtmlExamMessage({ source: "other", version: 1, type: "submit" })).toBe(false);
    expect(parseHtmlExamSubmission({ score: -1 }).ok).toBe(false);
  });
});
