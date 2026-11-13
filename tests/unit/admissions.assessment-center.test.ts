import { describe, expect, it } from "vitest";
import {
  assertCorrectionReason,
  assertHtmlOfficialMarks,
  htmlSubmissionPreview,
  isCounselorOfficialScore,
  isManualReviewQuestion,
  officialPercentage,
  officialResult,
  sumNativeMarks,
} from "@/lib/admissions/assessment-evaluation";
import {
  applyQuestionKind,
  assignedAttemptRows,
  candidateAssessmentStatus,
  formatAttemptMarks,
  isOfficialPass,
  questionKindOf,
  resultAttemptRows,
  summarizeAssessmentCenter,
  type AssessmentAttemptSnapshot,
  type AssessmentCenterAttemptRow,
  type AssessmentTestSnapshot,
} from "@/lib/admissions/assessment-center";
import { redactApplicantAssessmentResult } from "@/lib/admissions/met-runner";
import { questionsReadyToSave } from "@/lib/admissions/met-tests";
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

describe("assessment center assigned and results rows", () => {
  const row = (overrides: Partial<AssessmentCenterAttemptRow> = {}): AssessmentCenterAttemptRow => ({
    ...attempt(),
    applicant_name: "Ada Lovelace",
    application_number: "APP-1",
    programme_name: "MBA",
    test_title: "MET",
    test_code: "MET-1",
    score: 8,
    max_score: 10,
    ...overrides,
  });

  it("lists non-cancelled assignments and completed results only", () => {
    const rows = [
      row(),
      row({ id: "a2", status: "SCHEDULED", score: null, max_score: null, result: null }),
      row({ id: "a3", status: "CANCELLED", score: null, max_score: null, result: null }),
      row({ id: "a4", status: "PENDING_REVIEW", score: null, max_score: null, result: null }),
    ];
    expect(assignedAttemptRows(rows).map((item) => item.id)).toEqual(["a1", "a2", "a4"]);
    expect(resultAttemptRows(rows).map((item) => item.id)).toEqual(["a1", "a4"]);
  });

  it("formats recorded marks without inventing scores", () => {
    expect(formatAttemptMarks(row())).toBe("8 / 10");
    expect(formatAttemptMarks(row({ score: 7, max_score: null }))).toBe("7");
    expect(formatAttemptMarks(row({ status: "PENDING_REVIEW", score: null }))).toBe("Pending review");
    expect(formatAttemptMarks(row({ score: null, max_score: null, status: "SUBMITTED" }))).toBe("—");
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
    expect(
      htmlAssessmentPublishErrors("<button onclick=\"ISSMExam.submit({answers:[]})\">Done</button>", {
        cameraRequired: true,
      })[0],
    ).toMatch(/cannot be required/);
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
    const document = buildHtmlAssessmentDocument("<p>Exam</p>");
    expect(document).not.toContain("allow-same-origin");
    expect(document).not.toContain("camera");
  });
});

describe("official evaluation", () => {
  it("keeps an HTML client score out of the official result", () => {
    expect(
      assertHtmlOfficialMarks({ officialScore: null, officialMax: null, clientReportedScore: 100 }),
    ).toMatch(/not official/);
    expect(assertHtmlOfficialMarks({ officialScore: 8, officialMax: 10, clientReportedScore: 100 })).toBeNull();
    expect(officialPercentage(8, 10)).toBe(80);
    expect(officialResult(80, 40)).toBe("PASS");
    expect(officialResult(39, 40)).toBe("FAIL");
    expect(assertCorrectionReason("short")).toMatch(/reason/);
    expect(assertCorrectionReason("Awarded the written answer after review.")).toBeNull();
  });

  it("requires marks for written answers and ignores a blank optional one", () => {
    expect(isManualReviewQuestion({ question_type: "SHORT_TEXT", difficulty: "DESCRIPTIVE" })).toBe(true);
    expect(isManualReviewQuestion({ question_type: "SHORT_TEXT", difficulty: "SHORT_ANSWER" })).toBe(false);
    expect(
      sumNativeMarks([
        { marks: 1, awarded: 1, manual: false, required: true },
        { marks: 5, awarded: null, manual: true, required: true },
      ]).missing,
    ).toBe(true);
    expect(
      sumNativeMarks([
        { marks: 1, awarded: 1, manual: false, required: true },
        { marks: 5, awarded: 4, manual: true, required: true },
      ]),
    ).toMatchObject({ score: 5, max: 6, missing: false });
  });

  it("shows finalized counselor marks and hides them from applicants", () => {
    expect(
      isCounselorOfficialScore({
        status: "PENDING_REVIEW",
        score_verification: "UNVERIFIED",
        result: "PASS",
      }),
    ).toBe(false);
    expect(
      isCounselorOfficialScore({ status: "SUBMITTED", score_verification: "SERVER", result: "PASS" }),
    ).toBe(true);
    const summary = redactApplicantAssessmentResult({
      title: "Written test",
      status: "SUBMITTED",
      submittedAt: "2026-10-22T00:00:00Z",
      autoSubmitted: false,
      score: 87,
      maxScore: 100,
      percentage: 87,
      result: "PASS",
      evaluatorRemarks: "Strong written answer",
      clientReportedScore: 99,
    });
    const encoded = JSON.stringify(summary);
    expect(summary.score).toBeNull();
    expect(summary.result).toBeNull();
    expect(encoded).not.toContain("Strong written answer");
    expect(encoded).not.toContain("87");
    expect(encoded).not.toContain("99");
    expect(htmlSubmissionPreview({ answers: [{ id: "q1", value: "Because" }], score: 99, result: "PASS" })).toBe(
      JSON.stringify([{ id: "q1", value: "Because" }], null, 2),
    );
    expect(htmlSubmissionPreview({ answers: [{ id: "q1", value: "Because" }], score: 99 })).not.toContain("99");
  });

  it("keeps filled questions and drops a blank row before save", () => {
    const ready = questionsReadyToSave([
      {
        question_type: "SINGLE_CHOICE",
        prompt: "  Capital? ",
        options: ["A", "B"],
        correct_answer: ["A"],
        marks: 1,
      },
      {
        question_type: "SINGLE_CHOICE",
        prompt: "   ",
        options: ["A", "B"],
        correct_answer: ["A"],
        marks: 1,
      },
    ]);
    expect(ready).toEqual([
      {
        question_type: "SINGLE_CHOICE",
        prompt: "Capital?",
        options: ["A", "B"],
        correct_answer: ["A"],
        marks: 1,
        sort_order: 0,
      },
    ]);
    expect(questionsReadyToSave([])).toEqual([]);
  });
});
