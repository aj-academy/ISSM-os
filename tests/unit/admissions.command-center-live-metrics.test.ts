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
      href: "/admissions/automation/operations",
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
  it("preserves genuine zero counts and renders empty charts and rankings", () => {
    const html = render(emptyMetrics());
    expect(html.match(/No data available/g)).toHaveLength(6);
    expect(html.match(/>0<\/p>/g)).toHaveLength(6);
    expect(html).toContain("Pre-screening");
    expect(html).not.toContain("Data unavailable");
  });

  it("renders populated data, preserves zero alongside nonzero values, and keeps filtered links", () => {
    const metrics = emptyMetrics();
    metrics.businessJourney.overview.inAdmissionRounds = 42;
    metrics.businessJourney.overview.applications = 9;
    metrics.businessJourney.processQueue[0].value = 7;
    metrics.performance.topSources = [{ source: "COLLEGEDUNIA", leads: 13, applications: 0 }];
    metrics.performance.topProgrammes = [{ programme: "Live MBA", leads: 13 }];
    metrics.performance.topCounsellors = [{ counsellor: "Scoped counsellor", assignedLeads: 4 }];
    const html = render(metrics);
    expect(html).toContain("COLLEGEDUNIA");
    expect(html).toContain("0 apps");
    expect(html).toContain("Live MBA");
    expect(html).toContain("Scoped counsellor");
    expect(html).toContain(">9</p>");
    expect(html).not.toContain(">42</p>");
    expect(html).toContain("datePreset=TODAY");
  });

  it("shows unavailable growth, aging, and automation separately from empty data", () => {
    const metrics = emptyMetrics();
    metrics.growthTrend.complete = false;
    metrics.stageAging.eligibleApplicationCount = null;
    metrics.communicationHealth = null;
    const html = render(metrics);
    expect(html.match(/Data unavailable/g)).toHaveLength(3);
    expect(html).toContain("No data available");
    expect(html).not.toContain(">Failed</p>");
  });
});
