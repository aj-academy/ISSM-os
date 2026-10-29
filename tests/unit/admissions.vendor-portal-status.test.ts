import { describe, expect, it } from "vitest";
import {
  deriveVendorPortalSafeStatus,
  mapIntakeResultToVendorSubmitOutcome,
  maskMobile,
  pct,
} from "@/lib/admissions/vendor-portal-status";

describe("vendor portal status mapping", () => {
  it("maps intake results to vendor submit outcomes", () => {
    expect(mapIntakeResultToVendorSubmitOutcome("CREATED")).toBe("ACCEPTED");
    expect(mapIntakeResultToVendorSubmitOutcome("DUPLICATE")).toBe("DUPLICATE");
    expect(mapIntakeResultToVendorSubmitOutcome("AMBIGUOUS_DUPLICATE")).toBe("NEEDS_REVIEW");
    expect(mapIntakeResultToVendorSubmitOutcome("INVALID")).toBe("REJECTED");
    expect(mapIntakeResultToVendorSubmitOutcome("RECEIVED")).toBe("SUBMITTED");
  });

  it("derives admitted and application milestones without internal notes", () => {
    expect(
      deriveVendorPortalSafeStatus({
        intakeResult: "CREATED",
        confirmationStatus: "CONFIRMED",
      }),
    ).toBe("ADMITTED");

    expect(
      deriveVendorPortalSafeStatus({
        intakeResult: "CREATED",
        leadStatus: "CONVERTED",
        applicationStatus: "SUBMITTED",
        hasApplication: true,
      }),
    ).toBe("APPLICATION_SUBMITTED");

    expect(
      deriveVendorPortalSafeStatus({
        intakeResult: "DUPLICATE",
      }),
    ).toBe("DUPLICATE");
  });

  it("masks mobile and computes percentages safely", () => {
    expect(maskMobile("+91 98765 43210")).toBe("****3210");
    expect(maskMobile(null)).toBeNull();
    expect(pct(1, 0)).toBe(0);
    expect(pct(1, 4)).toBe(25);
  });
});
