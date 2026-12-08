import { describe, expect, it } from "vitest";
import {
  formatLeadListSource,
  leadListJourney,
} from "@/lib/admissions/lead-list-presentation";

describe("lead list presentation helpers", () => {
  it("maps journey from converted application id without inventing stages", () => {
    expect(leadListJourney({ converted_application_id: null, status: "NEW" })).toEqual({
      label: "Not Applied",
      href: null,
      tone: "neutral",
    });
    expect(
      leadListJourney({
        converted_application_id: "app-1",
        status: "CONVERTED",
      }),
    ).toEqual({
      label: "Application",
      href: "/admissions/applications/app-1",
      tone: "success",
    });
    expect(
      leadListJourney({
        converted_application_id: "app-2",
        status: "QUALIFIED",
      }),
    ).toEqual({
      label: "Started",
      href: "/admissions/applications/app-2",
      tone: "success",
    });
  });

  it("formats primary source with additional attribution badge", () => {
    expect(formatLeadListSource("Vendor Alpha")).toEqual({
      primary: "Vendor Alpha",
      badge: null,
      title: "Vendor Alpha",
    });
    expect(
      formatLeadListSource("Vendor Alpha", {
        additionalCount: 2,
        additionalLabels: ["Vendor Beta", "College Campaign"],
      }),
    ).toEqual({
      primary: "Vendor Alpha",
      badge: "+2",
      title: "Also received from: Vendor Beta, College Campaign",
    });
  });
});
