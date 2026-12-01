import { describe, expect, it } from "vitest";
import { leadDeskBootstrapPlan } from "@/lib/admissions/lead-desk-bootstrap";
import { resolveDateRangePreset } from "@/lib/admissions/date-range-presets";

describe("Lead Desk independent bootstrap", () => {
  it("still loads KPI metadata after SSR failure without retrying the failed list", () => {
    expect(leadDeskBootstrapPlan({
      configured: true, bootstrapClient: true, hasRows: false,
      loadError: "Leads are taking too long to load under current load. Please retry.",
    })).toEqual({ loadMeta: true, loadRows: false });
  });

  it("does not refetch successful server-rendered rows", () => {
    expect(leadDeskBootstrapPlan({
      configured: true, bootstrapClient: true, hasRows: true,
    })).toEqual({ loadMeta: true, loadRows: false });
  });

  it("loads an empty bootstrap shell and disables unconfigured requests", () => {
    expect(leadDeskBootstrapPlan({
      configured: true, bootstrapClient: true, hasRows: false,
    })).toEqual({ loadMeta: true, loadRows: true });
    expect(leadDeskBootstrapPlan({
      configured: false, bootstrapClient: true, hasRows: false,
    })).toEqual({ loadMeta: false, loadRows: false });
  });

  it("preserves November 2 to December 1 institution-local Last 30 Days", () => {
    expect(resolveDateRangePreset(
      "LAST_30_DAYS", null, null, new Date("2026-12-01T08:00:00Z"), "Asia/Kolkata",
    )).toEqual({
      from: "2026-11-01T18:30:00.000Z",
      to: "2026-12-01T18:29:59.999Z",
    });
  });
});
