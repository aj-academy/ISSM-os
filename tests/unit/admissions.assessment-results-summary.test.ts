import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) =>
    createElement("a", { href, ...rest }, children),
}));

import { ApplicationAssessmentResultsSummary } from "@/components/admissions/application-assessment-results-summary";
import {
  canEvaluateAdmissionsAssessments,
  canScheduleAdmissionsAssessments,
} from "@/lib/admissions/access";
import {
  assessmentResultsFromApplication,
  buildAssessmentResultsSummary,
  canViewAdmissionAssessmentResults,
  type AssessmentResultsMetAttempt,
  type AssessmentResultsProgrammeAttempt,
  type AssessmentResultsProgrammeMapping,
  type AssessmentResultsSummary,
} from "@/lib/admissions/assessment-results-summary";
import type { MetAttemptStaffRow } from "@/lib/admissions/met-runner";
import type { AdmissionApplicationAssessmentPanel } from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function met(
  overrides: Partial<AssessmentResultsMetAttempt> = {},
): AssessmentResultsMetAttempt {
  return {
    id: "met-1",
    attemptNumber: 1,
    status: "SUBMITTED",
    result: null,
    score: null,
    maxScore: 50,
    percentage: null,
    submittedAt: "2026-10-01T10:00:00.000Z",
    scoreVerification: "SERVER",
    testTitle: "ISSM MET",
    createdAt: "2026-10-01T09:00:00.000Z",
    ...overrides,
  };
}

function mapping(
  overrides: Partial<AssessmentResultsProgrammeMapping> = {},
): AssessmentResultsProgrammeMapping {
  return {
    id: "programme-1",
    name: "Aptitude",
    code: "APT",
    requirementLevel: "REQUIRED",
    status: "ACTIVE",
    maximumMarks: 25,
    ...overrides,
  };
}

function programmeAttempt(
  overrides: Partial<AssessmentResultsProgrammeAttempt> = {},
): AssessmentResultsProgrammeAttempt {
  return {
    id: "attempt-1",
    programAssessmentId: "programme-1",
    attemptNumber: 1,
    attemptStatus: "COMPLETED",
    result: "PASS",
    score: 20,
    maximumMarks: 25,
    evaluatedAt: "2026-10-02T08:00:00.000Z",
    ...overrides,
  };
}

function summarize(input: {
  canView?: boolean;
  metAttempts?: AssessmentResultsMetAttempt[];
  mappings?: AssessmentResultsProgrammeMapping[];
  programmeAttempts?: AssessmentResultsProgrammeAttempt[];
  r1Decision?: "COMPLETED" | "NOT_REQUIRED" | null;
  r1WaiverReason?: string | null;
}) {
  return buildAssessmentResultsSummary({
    canView: input.canView ?? true,
    metAttempts: input.metAttempts ?? [],
    mappings: input.mappings ?? [],
    programmeAttempts: input.programmeAttempts ?? [],
    r1Decision: input.r1Decision ?? null,
    r1WaiverReason: input.r1WaiverReason,
  });
}

function renderSummary(summary: AssessmentResultsSummary) {
  return renderToStaticMarkup(
    createElement(ApplicationAssessmentResultsSummary, { summary }),
  );
}

describe("assessment results summary", () => {
  it("shows an official MET pass", () => {
    const summary = summarize({
      metAttempts: [
        met({ result: "PASS", score: 40, maxScore: 50, percentage: 80 }),
      ],
    });
    expect(summary.met).toMatchObject({
      outcome: "PASS",
      marks: { kind: "marks", obtained: 40, maximum: 50, percentage: 80 },
    });
    const html = renderSummary(summary);
    expect(html).toContain("40 / 50");
    expect(html).toContain("80%");
    expect(html).toContain("Pass");
  });

  it("shows an official MET fail, including a real zero", () => {
    const summary = summarize({
      metAttempts: [
        met({ result: "FAIL", score: 0, maxScore: 50, percentage: 0 }),
      ],
    });
    expect(summary.met?.outcome).toBe("FAIL");
    expect(summary.met?.marks).toEqual({
      kind: "marks",
      obtained: 0,
      maximum: 50,
      percentage: 0,
    });
    expect(renderSummary(summary)).toContain("Fail");
  });

  it("withholds marks for pending review instead of showing zero", () => {
    const summary = summarize({
      metAttempts: [
        met({
          status: "PENDING_REVIEW",
          result: null,
          score: 0,
          percentage: 0,
          scoreVerification: "PENDING_REVIEW",
        }),
      ],
    });
    expect(summary.met?.outcome).toBe("PENDING_REVIEW");
    expect(summary.met?.marks).toEqual({ kind: "withheld" });
    const html = renderSummary(summary);
    expect(html).toContain("Pending review");
    expect(html).toContain("Not recorded");
    expect(html).not.toContain("0 /");
    expect(html).not.toContain("0%");
  });

  it("does not invent a score when the official result is missing", () => {
    const summary = summarize({
      metAttempts: [
        met({
          status: "SUBMITTED",
          result: null,
          score: null,
          percentage: null,
          scoreVerification: "SERVER",
        }),
      ],
    });
    expect(summary.met?.outcome).toBe("SCORE_NOT_RECORDED");
    expect(summary.met?.marks).toEqual({ kind: "withheld" });
    expect(renderSummary(summary)).not.toContain("0 /");
  });

  it("uses the latest attempt and lists each required programme assessment", () => {
    const summary = summarize({
      metAttempts: [
        met({
          id: "older",
          attemptNumber: 1,
          result: "PASS",
          score: 45,
          percentage: 90,
          createdAt: "2026-10-01T09:00:00.000Z",
        }),
        met({
          id: "newer",
          attemptNumber: 2,
          result: "FAIL",
          score: 12,
          maxScore: 50,
          percentage: 24,
          createdAt: "2026-10-03T09:00:00.000Z",
        }),
      ],
      mappings: [
        mapping({ id: "apt", name: "Aptitude", code: "APT" }),
        mapping({ id: "eng", name: "English", code: "ENG" }),
        mapping({
          id: "optional",
          name: "Portfolio",
          requirementLevel: "OPTIONAL",
        }),
      ],
      programmeAttempts: [
        programmeAttempt({
          programAssessmentId: "apt",
          result: "FAIL",
          score: 8,
          maximumMarks: 25,
        }),
        programmeAttempt({
          id: "eng-1",
          programAssessmentId: "eng",
          result: "PASS",
          score: 22,
          maximumMarks: 25,
          evaluatedAt: "2026-10-04T08:00:00.000Z",
        }),
      ],
    });
    expect(summary.met).toMatchObject({
      outcome: "FAIL",
      attemptNumber: 2,
      historyCount: 2,
      marks: { kind: "marks", obtained: 12, maximum: 50, percentage: 24 },
    });
    expect(summary.metBest).toMatchObject({
      outcome: "PASS",
      attemptNumber: 1,
      marks: { kind: "marks", obtained: 45, maximum: 50, percentage: 90 },
    });
    expect(summary.metOfficialReady).toBe(true);
    expect(summary.programmes.map((item) => [item.title, item.outcome, item.marks])).toEqual([
      ["Aptitude", "FAIL", { kind: "marks", obtained: 8, maximum: 25, percentage: null }],
      ["English", "PASS", { kind: "marks", obtained: 22, maximum: 25, percentage: null }],
    ]);
    const html = renderSummary(summary);
    expect(html).toContain("Aptitude");
    expect(html).toContain("English");
    expect(html).not.toContain("Portfolio");
    expect(html).toContain('href="?tab=assessment"');
    expect(html).toContain("Online MET · latest");
    expect(html).toContain("Online MET · best official");
  });

  it("links to the existing lead workspace for counsellor assignment after official marks", () => {
    const summary = summarize({
      metAttempts: [met({ result: "PASS", score: 40, maxScore: 50, percentage: 80 })],
    });
    expect(summary.metOfficialReady).toBe(true);
    const html = renderToStaticMarkup(
      createElement(ApplicationAssessmentResultsSummary, {
        summary,
        assignCounsellorHref: "/admissions/leads/lead-1",
      }),
    );
    expect(html).toContain('data-assign-counsellor-cta="true"');
    expect(html).toContain('href="/admissions/leads/lead-1"');
    expect(html).toContain("Assign counsellor");
    expect(html).toContain("never auto-assigns");
  });

  it("says not attempted when there is no MET or required programme attempt", () => {
    const summary = summarize({
      mappings: [mapping({ name: "Aptitude" })],
    });
    expect(summary.met?.outcome).toBe("NOT_ATTEMPTED");
    expect(summary.met?.marks).toEqual({ kind: "none" });
    expect(summary.programmes[0]).toMatchObject({
      outcome: "NOT_ATTEMPTED",
      marks: { kind: "none" },
    });
    const html = renderSummary(summary);
    expect(html).toContain("Not attempted");
    expect(html).not.toContain("0 /");
  });

  it("keeps an R1 waiver separate from an assessment pass", () => {
    const waived = summarize({
      r1Decision: "NOT_REQUIRED",
      r1WaiverReason: "Prior qualification accepted.",
      mappings: [mapping()],
    });
    expect(waived.r1Waiver?.reason).toBe("Prior qualification accepted.");
    expect(waived.met?.outcome).toBe("NOT_ATTEMPTED");
    expect(waived.programmes[0]?.outcome).toBe("NOT_ATTEMPTED");
    const html = renderSummary(waived);
    expect(html).toContain('data-r1-waiver="true"');
    expect(html).toContain("R1 waived separately");
    expect(html).not.toContain(">Pass<");

    const waivedFail = summarize({
      r1Decision: "NOT_REQUIRED",
      metAttempts: [met({ result: "FAIL", score: 11, percentage: 22 })],
    });
    expect(waivedFail.met?.outcome).toBe("FAIL");
    expect(waivedFail.r1Waiver).not.toBeNull();
  });

  it("hides marks from roles that cannot schedule or evaluate assessments", () => {
    const hiddenRoles = [
      "PANEL_MEMBER",
      "MARKETING_USER",
      "VENDOR_USER",
      "ADMISSIONS_AUDITOR",
      "SELECTION_COORDINATOR",
    ];
    for (const role of hiddenRoles) {
      expect(canScheduleAdmissionsAssessments(["FACULTY"], true, [], role)).toBe(false);
      expect(canEvaluateAdmissionsAssessments(["FACULTY"], true, [], role)).toBe(false);
    }
    expect(canScheduleAdmissionsAssessments(["STUDENT"], false, [], null)).toBe(false);
    expect(canEvaluateAdmissionsAssessments(["STUDENT"], false, [], null)).toBe(false);
    expect(
      canViewAdmissionAssessmentResults({
        canScheduleAssessments: false,
        canEvaluateAssessments: false,
      }),
    ).toBe(false);
    expect(
      canViewAdmissionAssessmentResults({
        canScheduleAssessments: canScheduleAdmissionsAssessments(
          ["FACULTY"],
          true,
          [],
          "COUNSELLOR",
        ),
        canEvaluateAssessments: false,
      }),
    ).toBe(true);

    const summary = summarize({
      canView: false,
      metAttempts: [met({ result: "PASS", score: 42, percentage: 84 })],
      mappings: [mapping()],
      programmeAttempts: [programmeAttempt({ score: 19 })],
      r1Decision: "NOT_REQUIRED",
      r1WaiverReason: "Hidden reason",
    });
    expect(summary).toEqual({
      visible: false,
      met: null,
      metBest: null,
      programmes: [],
      requiredCount: 0,
      r1Waiver: null,
      metOfficialReady: false,
    });
    expect(renderSummary(summary)).toBe("");
  });

  it("stacks on small screens and sits in two columns from the medium breakpoint", () => {
    const html = renderSummary(
      summarize({
        metAttempts: [met({ result: "PASS", score: 40, percentage: 80 })],
      }),
    );
    expect(html).toContain("grid-cols-1");
    expect(html).toContain("md:grid-cols-2");
    expect(html).toContain('data-layout="stacked-mobile"');
    expect(html).toContain('data-assessment-results-summary');
  });

  it("reuses the loaded application rows and does not write", () => {
    const page = read("src/app/(protected)/admissions/applications/[applicationId]/page.tsx");
    const tabLoader = read("src/server/services/admissions/application-detail-tab.ts");
    const detail = read("src/components/admissions/application-detail.tsx");
    const summaryLib = read("src/lib/admissions/assessment-results-summary.ts");
    const summaryUi = read("src/components/admissions/application-assessment-results-summary.tsx");
    expect(page).toContain("deferTabPanels");
    expect(page).not.toContain("listMetAttemptsForApplication(");
    expect(page).not.toContain("getApplicationAssessmentPanel(");
    expect(tabLoader.split("listMetAttemptsForApplication(").length - 1).toBe(2);
    expect(tabLoader.split("getApplicationAssessmentPanel(").length - 1).toBe(2);
    expect(detail).toContain("assessmentResultsFromApplication");
    expect(detail).not.toContain("listMetAttemptsForApplication");
    expect(summaryLib).not.toContain("supabase");
    expect(summaryLib).not.toContain(".from(");
    expect(summaryUi).not.toContain("action=");
    expect(summaryUi).not.toContain("use server");
    expect(summaryLib).not.toContain("use server");

    const fromRows = assessmentResultsFromApplication({
      canScheduleAssessments: true,
      canEvaluateAssessments: false,
      metAttempts: [
        {
          id: "met-row",
          attempt_number: 1,
          status: "SUBMITTED",
          result: "PASS",
          score: 40,
          max_score: 50,
          percentage: 80,
          submitted_at: "2026-10-01T10:00:00.000Z",
          score_verification: "SERVER",
          test_title: "ISSM MET",
          created_at: "2026-10-01T09:00:00.000Z",
        } as MetAttemptStaffRow,
      ],
      panel: {
        mappings: [
          {
            id: "programme-1",
            assessment_name: "Aptitude",
            assessment_code: "APT",
            requirement_level: "REQUIRED",
            status: "ACTIVE",
            maximum_marks: 25,
          },
        ],
        attempts: [
          {
            id: "attempt-1",
            program_assessment_id: "programme-1",
            attempt_number: 1,
            attempt_status: "COMPLETED",
            result: "PENDING",
            score: 0,
            maximum_marks: 25,
            evaluated_at: null,
          },
        ],
      } as unknown as Pick<AdmissionApplicationAssessmentPanel, "mappings" | "attempts">,
      r1Decision: null,
    });
    expect(fromRows.met?.marks).toEqual({
      kind: "marks",
      obtained: 40,
      maximum: 50,
      percentage: 80,
    });
    expect(fromRows.programmes[0]?.marks).toEqual({ kind: "withheld" });
    expect(fromRows.programmes[0]?.outcome).toBe("PENDING");
  });
});
