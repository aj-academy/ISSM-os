import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("admissions Command Center premium redesign", () => {
  const commandCenter = read("src/components/admissions/command-center.tsx");

  it("keeps the Command Center title and foundation string anchors", () => {
    expect(commandCenter).toContain("Admissions Command Center");
    expect(commandCenter).toContain("Today's priorities");
    expect(commandCenter).toContain("Today's Action Center");
    expect(commandCenter).toContain("Five-round admissions funnel");
    expect(commandCenter).toContain("Needs attention");
  });

  it("surfaces Needs Attention before advanced analytics and exposes View queue", () => {
    expect(commandCenter).toContain("needs-attention-card");
    expect(commandCenter).toContain("View queue");
    expect(commandCenter).toContain("AdmissionsKpiGrid");
    expect(commandCenter).toContain("AdmissionsStatCard");
    const needsIdx = commandCenter.indexOf("Needs attention");
    const advancedIdx = commandCenter.indexOf("Advanced analytics");
    expect(needsIdx).toBeGreaterThan(0);
    expect(advancedIdx).toBeGreaterThan(needsIdx);
  });

  it("does not render a fabricated Target achievement KPI", () => {
    expect(commandCenter).not.toContain("Target achievement");
    expect(commandCenter).toContain("Overdue follow-ups");
    expect(commandCenter).toContain("queues.overdueFollowUps");
  });

  it("preserves funnel visibility helper and filter wiring", () => {
    expect(commandCenter).toContain("visibleCommandCenterFunnelStages");
    expect(commandCenter).not.toContain("CommandCenterFiltersPanel");
    expect(commandCenter).toContain("withCommandCenterFilters");
    expect(commandCenter).toContain("Admissions funnel");
  });

  it("does not touch split analytics loaders", () => {
    const population = read("src/server/services/admissions/command-center-population.ts");
    expect(population).toContain("getCommandCenterPrimaryMetrics");
    expect(population).toContain("getCommandCenterSecondaryMetrics");
    const metricsPanel = read("src/app/(protected)/admissions/dashboard/dashboard-metrics.tsx");
    expect(metricsPanel).toContain("getCommandCenterPrimaryMetrics");
    expect(metricsPanel).toContain("getCommandCenterSecondaryMetrics");
  });

  it("keeps team performance permission gate", () => {
    expect(commandCenter).toContain("showTeamPerformance");
    expect(commandCenter).toContain("canManageTeam");
  });

  it("documents the audit table", () => {
    const audit = read("docs/admissions/PROMPT_05_COMMAND_CENTER_AUDIT.md");
    expect(audit).toContain("KEEP");
    expect(audit).toContain("REDESIGN");
    expect(audit).toContain("getDashboardPrimaryAnalytics");
    expect(audit).toContain("Prompt 04");
  });
});
