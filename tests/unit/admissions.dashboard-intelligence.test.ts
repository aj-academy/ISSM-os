import { describe, expect, it } from "vitest";
import {
  applicationConfirmationEventAt,
  applicationSubmissionEventAt,
  type CommandCenterApplicationRow,
} from "@/lib/admissions/command-center-filters";
import {
  agingBucketForDays,
  buildGrowthTrendSeries,
  buildStageAgingRows,
  civilDaySpan,
  computePeriodDelta,
  formatPeriodDelta,
  previousCivilWindow,
  stockRatioPercent,
} from "@/lib/admissions/dashboard-intelligence";

describe("dashboard intelligence pure helpers", () => {
  it("buckets aging days", () => {
    expect(agingBucketForDays(0)).toBe("0_2");
    expect(agingBucketForDays(2)).toBe("0_2");
    expect(agingBucketForDays(3)).toBe("3_7");
    expect(agingBucketForDays(7)).toBe("3_7");
    expect(agingBucketForDays(8)).toBe("8_plus");
  });

  it("computes previous civil window of equal length", () => {
    expect(previousCivilWindow({ fromCivil: "2026-10-01", toCivil: "2026-10-30" })).toEqual({
      fromCivil: "2026-09-01",
      toCivil: "2026-09-30",
    });
    expect(civilDaySpan("2026-10-01", "2026-10-30")).toBe(30);
  });

  it("returns null conversion for zero denominator and allows ratios over 100%", () => {
    expect(stockRatioPercent(30, 0)).toBeNull();
    expect(stockRatioPercent(30, 18)).toBe(166.7);
  });

  it("formats period deltas without fabricating prior data", () => {
    expect(formatPeriodDelta(computePeriodDelta(5, null))).toBe("No prior period");
    expect(formatPeriodDelta(computePeriodDelta(5, 0))).toContain("prior was 0");
    expect(formatPeriodDelta(computePeriodDelta(12, 10))).toContain("+2");
    expect(formatPeriodDelta(computePeriodDelta(null, null))).toBe("No prior period");
    expect(formatPeriodDelta(computePeriodDelta(null, 5))).toBe("No prior period");
  });

  it("builds growth trend with separate event series and zero fill", () => {
    const { granularity, points } = buildGrowthTrendSeries({
      leadCreatedAts: ["2026-10-02T10:00:00.000Z"],
      applicationEventAts: ["2026-10-03T10:00:00.000Z"],
      confirmationAts: ["2026-10-03T12:00:00.000Z"],
      fromCivil: "2026-10-01",
      toCivil: "2026-10-03",
      timeZone: "UTC",
    });
    expect(granularity).toBe("day");
    expect(points).toHaveLength(3);
    expect(points.map((p) => p.newLeads)).toEqual([0, 1, 0]);
    expect(points.map((p) => p.submittedApplications)).toEqual([0, 0, 1]);
    expect(points.map((p) => p.confirmedAdmissions)).toEqual([0, 0, 1]);
  });

  it("does not substitute created_at for missing submission or confirmation events", () => {
    const base: CommandCenterApplicationRow = {
      id: "app-1",
      status: "SUBMITTED",
      programmeId: null,
      cycleId: null,
      createdAt: "2026-10-02T10:00:00.000Z",
      submittedAt: null,
      confirmedAt: null,
      currentRound: null,
      confirmationStatus: "CONFIRMED",
    };
    const applications = [
      base,
      {
        ...base,
        id: "app-2",
        submittedAt: "2026-10-03T10:00:00.000Z",
        confirmedAt: "2026-10-04T10:00:00.000Z",
      },
    ];
    const compact = (values: Array<string | null>) =>
      values.filter((value): value is string => value !== null);
    const { points } = buildGrowthTrendSeries({
      leadCreatedAts: [],
      applicationEventAts: compact(applications.map(applicationSubmissionEventAt)),
      confirmationAts: compact(applications.map(applicationConfirmationEventAt)),
      fromCivil: "2026-10-02",
      toCivil: "2026-10-04",
      timeZone: "UTC",
    });
    expect(points.map((point) => point.submittedApplications)).toEqual([0, 1, 0]);
    expect(points.map((point) => point.confirmedAdmissions)).toEqual([0, 0, 1]);
  });

  it("builds stage aging rows without inventing counts", () => {
    const rows = buildStageAgingRows({
      stages: [
        {
          stageKey: "ROUND_1_MET",
          stageLabel: "MET",
          href: "/admissions/applications?businessRound=ROUND_1_MET",
          agesDays: [1, 4, 10],
        },
      ],
    });
    expect(rows[0]?.pending).toBe(3);
    expect(rows[0]?.buckets).toEqual({ "0_2": 1, "3_7": 1, "8_plus": 1 });
  });
});
