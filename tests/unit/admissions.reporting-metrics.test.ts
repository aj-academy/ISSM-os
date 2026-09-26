import { describe, expect, it } from "vitest";
import {
  buildFunnelStages,
  formatConversionPercent,
  resolveApplicationDateValue,
  safeDivide,
  toConversionPercent,
  type FunnelCounts,
} from "@/server/services/admissions/reporting/metrics";

describe("safeDivide", () => {
  it("divides two finite numbers", () => {
    expect(safeDivide(1, 4)).toBe(0.25);
  });

  it("returns null for a zero denominator instead of Infinity/NaN", () => {
    expect(safeDivide(5, 0)).toBeNull();
  });

  it("returns null for a null/undefined denominator", () => {
    expect(safeDivide(5, null)).toBeNull();
    expect(safeDivide(5, undefined)).toBeNull();
  });

  it("returns null for a non-finite numerator", () => {
    expect(safeDivide(Number.NaN, 4)).toBeNull();
  });
});

describe("toConversionPercent / formatConversionPercent", () => {
  it("rounds to 1 decimal place", () => {
    expect(toConversionPercent(1, 3)).toBe(33.3);
  });

  it("returns null (not 0) for a zero denominator, and formats it as an em dash", () => {
    expect(toConversionPercent(0, 0)).toBeNull();
    expect(formatConversionPercent(null)).toBe("—");
  });

  it("formats a resolved percent with a trailing %", () => {
    expect(formatConversionPercent(toConversionPercent(1, 2))).toBe("50%");
  });
});

describe("buildFunnelStages", () => {
  const counts: FunnelCounts = {
    leads: 100,
    applications: 50,
    eligible: 40,
    interviewed: 30,
    selected: 20,
    offers: 15,
    confirmed: 10,
  };

  it("orders stages leads through confirmed", () => {
    const stages = buildFunnelStages(counts);
    expect(stages.map((s) => s.key)).toEqual([
      "leads",
      "applications",
      "eligible",
      "interviewed",
      "selected",
      "offers",
      "confirmed",
    ]);
  });

  it("computes conversionFromPrevious relative to the immediately preceding stage", () => {
    const stages = buildFunnelStages(counts);
    const applications = stages.find((s) => s.key === "applications")!;
    expect(applications.conversionFromPrevious).toBe(50);
    const eligible = stages.find((s) => s.key === "eligible")!;
    expect(eligible.conversionFromPrevious).toBe(80);
  });

  it("computes conversionFromFirst relative to the leads count, and null for leads itself", () => {
    const stages = buildFunnelStages(counts);
    const leads = stages.find((s) => s.key === "leads")!;
    expect(leads.conversionFromPrevious).toBeNull();
    expect(leads.conversionFromFirst).toBeNull();
    const confirmed = stages.find((s) => s.key === "confirmed")!;
    expect(confirmed.conversionFromFirst).toBe(10);
  });

  it("returns null conversion (not 0/NaN) when a stage count is zero", () => {
    const zeroLeads: FunnelCounts = { ...counts, leads: 0, applications: 0 };
    const stages = buildFunnelStages(zeroLeads);
    const applications = stages.find((s) => s.key === "applications")!;
    expect(applications.conversionFromPrevious).toBeNull();
    expect(applications.conversionFromFirst).toBeNull();
  });
});

describe("resolveApplicationDateValue", () => {
  it("prefers submitted_at when present", () => {
    expect(
      resolveApplicationDateValue({
        submitted_at: "2026-02-01T00:00:00.000Z",
        created_at: "2026-01-01T00:00:00.000Z",
      }),
    ).toBe("2026-02-01T00:00:00.000Z");
  });

  it("falls back to created_at when submitted_at is null", () => {
    expect(
      resolveApplicationDateValue({
        submitted_at: null,
        created_at: "2026-01-01T00:00:00.000Z",
      }),
    ).toBe("2026-01-01T00:00:00.000Z");
  });
});
