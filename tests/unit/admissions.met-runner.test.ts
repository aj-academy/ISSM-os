import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canonicalizeMetAnswer,
  formatMetCountdown,
  formatMetPublishedTestLabel,
  metSecondsRemaining,
  pickBestOfficialMetAttempt,
  pickLatestMetAttempt,
  seededShuffle,
  sortMetAnswerKeyByOptions,
  type MetAttemptStaffRow,
  type MetPublishedTestOption,
} from "@/lib/admissions/met-runner";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("MET answer canonicalisation", () => {
  const single = { question_type: "SINGLE_CHOICE", options: ["A", "B", "C"], correct_answer: ["B"] };
  const multi = {
    question_type: "MULTIPLE_CHOICE",
    options: ["A", "B", "C", "D"],
    correct_answer: ["C", "A"],
  };
  const number = { question_type: "NUMBER", options: [], correct_answer: ["42"] };

  it("accepts a valid single choice and rejects unknown options", () => {
    expect(canonicalizeMetAnswer(single, ["B"])).toEqual(["B"]);
    expect(() => canonicalizeMetAnswer(single, ["Z"])).toThrow();
    expect(() => canonicalizeMetAnswer(single, ["A", "B"])).toThrow();
  });

  it("returns [] for unanswered input", () => {
    expect(canonicalizeMetAnswer(single, [])).toEqual([]);
    expect(canonicalizeMetAnswer(single, "  ")).toEqual([]);
  });

  it("matches multi-choice regardless of the order selected", () => {
    expect(canonicalizeMetAnswer(multi, ["A", "C"])).toEqual(["C", "A"]);
    expect(canonicalizeMetAnswer(multi, ["C", "A"])).toEqual(["C", "A"]);
    expect(canonicalizeMetAnswer(multi, ["D", "A"])).toEqual(["A", "D"]);
    expect(() => canonicalizeMetAnswer(multi, ["A", "X"])).toThrow();
  });

  it("normalises numeric answers to the stored representation", () => {
    expect(canonicalizeMetAnswer(number, ["42.0"])).toEqual(["42"]);
    expect(canonicalizeMetAnswer(number, ["7"])).toEqual(["7"]);
    expect(canonicalizeMetAnswer({ ...number, correct_answer: [42] }, ["42"])).toEqual([42]);
    expect(() => canonicalizeMetAnswer(number, ["abc"])).toThrow();
  });

  it("limits free-text size", () => {
    expect(() =>
      canonicalizeMetAnswer({ question_type: "SHORT_TEXT", options: [], correct_answer: [] }, "x".repeat(2001)),
    ).toThrow();
  });

  it("sorts answer keys by option order", () => {
    expect(sortMetAnswerKeyByOptions(["A", "B", "C"], ["C", "A"])).toEqual(["A", "C"]);
  });
});

describe("MET runner helpers", () => {
  it("shuffles deterministically per seed without losing items", () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    const a = seededShuffle(items, "attempt-1");
    expect(a).toEqual(seededShuffle(items, "attempt-1"));
    expect([...a].sort()).toEqual(items);
  });

  it("derives countdown from the server deadline with clock skew", () => {
    const now = 1_000_000;
    const deadline = new Date(now + 90_000 + 5_000).toISOString();
    expect(metSecondsRemaining(deadline, 5_000, now)).toBe(90);
    expect(metSecondsRemaining(deadline, 0, now + 200_000)).toBe(0);
    expect(formatMetCountdown(75)).toBe("01:15");
    expect(formatMetCountdown(3725)).toBe("1:02:05");
  });

  it("labels HTML exams without a misleading 0 Q count", () => {
    const htmlTest = {
      title: "MET HTML",
      code: "MET-H",
      duration_minutes: 45,
      question_count: 0,
      has_short_text: false,
      delivery_mode: "HTML",
    } as MetPublishedTestOption;
    expect(formatMetPublishedTestLabel(htmlTest)).toContain("HTML exam");
    expect(formatMetPublishedTestLabel(htmlTest)).not.toContain("0 Q");

    const nativeTest = {
      ...htmlTest,
      delivery_mode: "NATIVE",
      question_count: 40,
    } as MetPublishedTestOption;
    expect(formatMetPublishedTestLabel(nativeTest)).toContain("40 Q");
  });

  it("picks latest and best official MET attempts separately", () => {
    const attempts = [
      {
        id: "a1",
        attempt_number: 1,
        status: "SUBMITTED",
        score: 45,
        percentage: 90,
        result: "PASS",
        score_verification: "SERVER",
        created_at: "2026-10-01T09:00:00.000Z",
      },
      {
        id: "a2",
        attempt_number: 2,
        status: "SUBMITTED",
        score: 12,
        percentage: 24,
        result: "FAIL",
        score_verification: "SERVER",
        created_at: "2026-10-03T09:00:00.000Z",
      },
    ] as MetAttemptStaffRow[];
    expect(pickLatestMetAttempt(attempts)?.id).toBe("a2");
    expect(pickBestOfficialMetAttempt(attempts)?.id).toBe("a1");
  });
});

describe("MET runner security wiring", () => {
  const service = read("src/server/services/admissions/met-runner.ts");
  const lib = read("src/lib/admissions/met-runner.ts");
  const client = read("src/components/admissions/met-runner.tsx");
  const panel = read("src/components/admissions/application-met-panel.tsx");
  const page = read("src/app/met/[token]/page.tsx");

  it("is server-only and hashes tokens", () => {
    expect(service.startsWith('import "server-only";')).toBe(true);
    expect(service).toContain('createHash("sha256")');
    expect(service).toContain('randomBytes(32).toString("base64url")');
    expect(service).toContain("/met/${rawToken}");
    expect(service).toContain("createManualJob");
    expect(service).toContain("idempotencyKey: `met-invitation:${attempt.id}`");
    expect(service).toContain("resolveAppUrl");
  });

  it("never selects the answer key or explanation for students", () => {
    const runnerQuestionSelect = service.match(
      /\.select\("id, question_type, prompt, options, marks, section_label, sort_order, created_at"\)/,
    );
    expect(runnerQuestionSelect).not.toBeNull();
    expect(lib).not.toMatch(/MetRunnerQuestion = \{[^}]*correct_answer/);
    expect(lib).not.toMatch(/MetRunnerQuestion = \{[^}]*explanation/);
    expect(client).not.toContain("correct_answer");
    expect(client).not.toContain("explanation");
    expect(panel).not.toContain("token_hash");
    expect(service).not.toMatch(/STAFF_ATTEMPT_COLUMNS =\s*"[^"]*token_hash/);
  });

  it("uses the DB RPCs and the service role for public flows", () => {
    expect(service).toContain("admissions_met_start_attempt");
    expect(service).toContain("admissions_met_save_answer");
    expect(service).toContain("admissions_met_submit_attempt");
    expect(service).toContain("createServiceRoleClient");
    expect(service).toContain("requireAdmissionsApplicationsWriter");
  });

  it("serves a public, noindex page without the staff shell", () => {
    expect(page).toContain("index: false");
    expect(page).not.toContain("ShellPageChrome");
    expect(page).not.toContain("guardAdmissionsStaffRoute");
    expect(client).toContain('role="timer"');
    expect(client).toContain("submitMetAttemptAction(token, auto)");
  });

  it("warns that SHORT_TEXT causes PENDING_REVIEW", () => {
    expect(lib).toContain("PENDING_REVIEW");
    expect(read("src/components/admissions/met-test-editor.tsx")).toContain("short-text");
    expect(panel).toContain("MET_SHORT_TEXT_WARNING");
  });

  it("supports cancel-and-replace retests and reschedule without parallel create paths", () => {
    expect(service).toContain("cancelActiveFirst");
    expect(service).toContain("retestReason");
    expect(service).toContain("rescheduleMetAttempt");
    expect(panel).toContain("rescheduleMetAttemptAction");
    expect(panel).toContain("Cancel &amp; replace");
    expect(panel).toContain("Asia/Kolkata");
    expect(panel).toContain("formatMetPublishedTestLabel");
    expect(read("src/server/actions/admissions-met-runner.ts")).toContain(
      "rescheduleMetAttemptAction",
    );
  });
});
