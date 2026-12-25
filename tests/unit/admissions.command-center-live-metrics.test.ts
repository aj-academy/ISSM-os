import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CommandCenterSecondaryCharts } from "@/components/admissions/command-center-secondary";
import { computeSeatCapacityHealth } from "@/lib/admissions/business-journey";
import { parseCommandCenterFilters } from "@/lib/admissions/command-center-filters";
import type { AdmissionsCommandCenterSecondary } from "@/server/services/admissions/command-center";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) =>
    createElement("a", { href }, children),
}));

function emptyMetrics(): AdmissionsCommandCenterSecondary {
  return {
    performance: {
      dateRangeLabel: "02 Dec",
      topSources: [],
      topProgrammes: [],
      topCounsellors: [],
    },
    growthTrend: { points: [], granularity: "day", dateRangeLabel: "02 Dec", complete: true },
    stageAging: {
      rows: [],
      agingBasis: "application_submission_age",
      note: "Application age",
      truncated: false,
      sampledApplicationCount: 0,
      eligibleApplicationCount: 0,
    },
    businessJourney: {
      overview: {
        totalLeads: 0,
        applications: 0,
        inAdmissionRounds: 0,
        activeInJourney: 0,
        readyToConfirm: 0,
        confirmed: 0,
        conversionPercent: null,
      },
      seatHealth: computeSeatCapacityHealth({ capacities: [], confirmed: 0 }),
      scope: {},
      funnel: [],
      processQueue: [
        { key: "PRE_SCREENING", label: "Pre-screening", value: 0, href: "/admissions/applications" },
      ],
    },
    leadRisk: [],
    communicationHealth: {
      available: true,
      emailJobsPending: 0,
      emailJobsFailedRecent: 0,
      href: "/admissions/communications/email-automation?tab=history",
    },
  };
}

function render(secondary: AdmissionsCommandCenterSecondary) {
  return renderToStaticMarkup(createElement(CommandCenterSecondaryCharts, {
    secondary,
    filters: parseCommandCenterFilters({ datePreset: "TODAY" }),
  }));
}

describe("Admissions dashboard live metrics", () => {
  it("preserves empty source chart and sample team bars", () => {
    const html = render(emptyMetrics());
    expect(html).toContain("Lead Source Performance");
    expect(html).toContain("Team Performance");
    expect(html).toContain("sample");
    expect(html).toContain("Asha Menon");
    expect(html).toContain("team-performance-bars");
    expect(html).not.toContain("Data unavailable");
  });

  it("renders populated source/team data and keeps filtered links", () => {
    const metrics = emptyMetrics();
    metrics.performance.topSources = [{ source: "COLLEGEDUNIA", leads: 13, applications: 0 }];
    metrics.performance.topCounsellors = [{ counsellor: "Scoped counsellor", assignedLeads: 4 }];
    const html = render(metrics);
    expect(html).toContain("COLLEGEDUNIA");
    expect(html).toContain("Scoped counsellor");
    expect(html).toContain("13 leads");
    expect(html).toContain("4 assigned");
    expect(html).not.toContain("sample");
    expect(html).not.toContain("Programme Performance");
    expect(html).not.toContain("Application Age");
    expect(html).not.toContain("Process Queue");
    expect(html).toContain("datePreset=TODAY");
  });

  it("does not render removed heavy analytics cards", () => {
    const metrics = emptyMetrics();
    const html = render(metrics);
    expect(html).not.toContain("Business Journey");
    expect(html).not.toContain("Application Age");
    expect(html).not.toContain("Automation");
    expect(html).not.toContain("Programme Performance");
    expect(html).not.toContain("Process Queue");
  });
});
