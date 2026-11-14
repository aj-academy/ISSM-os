import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

describe("Assessment Center performance contracts", () => {
  it("keeps attempt table scan off the Assessment Center RSC critical path", () => {
    const source = readFileSync(
      resolve(root, "src/server/services/admissions/met-tests.ts"),
      "utf8",
    );
    const start = source.indexOf("export async function getAssessmentCenterSnapshot");
    const end = source.indexOf("export async function listAssessmentCenterAttempts");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const snapshot = source.slice(start, end);
    expect(snapshot).not.toContain("loadAttemptSnapshots");
    expect(snapshot).not.toContain("admission_met_questions");
    expect(snapshot).toContain("deferAttempts: true");
    expect(source.slice(end)).toContain("loadAttemptSnapshots");
    expect(source).toContain("TEST_CENTER_NAV_COLUMNS");
    expect(source).toContain("listMetTestsForCenterNav");
    expect(source).toContain("maxMarksByTestId");
  });

  it("hydrates attempt-derived stats through the deferred attempts action", () => {
    const action = readFileSync(
      resolve(root, "src/server/actions/admissions-assessment-center.ts"),
      "utf8",
    );
    const workspace = readFileSync(
      resolve(root, "src/components/admissions/assessment-center-workspace.tsx"),
      "utf8",
    );
    expect(action).toContain("testCounts");
    expect(action).toContain("stats:");
    expect(workspace).toContain("data-assessment-stats-pending");
    expect(workspace).toContain("result.testCounts");
    expect(workspace).toContain("setLiveStats(result.stats)");
  });
});
