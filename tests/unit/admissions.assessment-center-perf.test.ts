import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

describe("Assessment Center performance contracts", () => {
  it("loads attempt snapshots on the Assessment Center RSC path with shared auth (Phase 5)", () => {
    const source = readFileSync(
      resolve(root, "src/server/services/admissions/met-tests.ts"),
      "utf8",
    );
    const start = source.indexOf("export async function getAssessmentCenterSnapshot");
    const end = source.indexOf("export async function listAssessmentCenterAttempts");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const snapshot = source.slice(start, end);
    // Correct-data shares the page auth/client — no deferred empty attempts shell.
    expect(snapshot).toContain("loadAttemptSnapshots");
    expect(snapshot).toContain("deferAttempts: false");
    expect(snapshot).toContain("deferApplicationHydrate: true");
    expect(snapshot).not.toContain("hydrateAttemptApplications");
    expect(snapshot).toContain("TEST_CENTER_NAV_COLUMNS");
    expect(snapshot).not.toContain("listMetTests()");
  });

  it("keeps a deferred attempts action available with parallel application hydrate", () => {
    const action = readFileSync(
      resolve(root, "src/server/actions/admissions-assessment-center.ts"),
      "utf8",
    );
    const source = readFileSync(
      resolve(root, "src/server/services/admissions/met-tests.ts"),
      "utf8",
    );
    const workspace = readFileSync(
      resolve(root, "src/components/admissions/assessment-center-workspace.tsx"),
      "utf8",
    );
    expect(action).toContain("loadAssessmentCenterAttemptsAction");
    expect(action).toContain("loadAssessmentCenterApplicationsAction");
    expect(source).toContain("ATTEMPT_APPLICATION_HYDRATE_CONCURRENCY");
    expect(workspace).toContain("data-assessment-stats-pending");
    expect(workspace).toContain("deferAttempts");
  });
});
