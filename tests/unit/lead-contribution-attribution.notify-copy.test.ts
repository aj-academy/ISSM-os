import { describe, expect, it } from "vitest";
import {
  formatNewLeadReceivedNotificationBody,
  resolveLeadSourceDisplayLabel,
} from "@/lib/admissions/lead-contribution-attribution";

describe("new lead notification copy", () => {
  it("uses integration page labels for Meta / Google / Website", () => {
    expect(
      resolveLeadSourceDisplayLabel({ externalProvider: "META_LEAD_ADS", source: "META_LEAD_ADS" }),
    ).toBe("Meta Lead Ads");
    expect(
      resolveLeadSourceDisplayLabel({
        externalProvider: "GOOGLE_ADS_LEAD_FORMS",
        source: "GOOGLE_ADS",
      }),
    ).toBe("Google Ads Lead Forms");
    expect(
      resolveLeadSourceDisplayLabel({ externalProvider: "WEBSITE_API", source: "WEBSITE" }),
    ).toBe("Website / API");
    expect(
      resolveLeadSourceDisplayLabel({ externalProvider: "COLLEGEDUNIA", source: "COLLEGEDUNIA" }),
    ).toBe("Collegedunia");
  });

  it("prefers registered vendor catalogue name", () => {
    expect(
      resolveLeadSourceDisplayLabel({
        externalProvider: "VENDOR_PORTAL",
        primarySourceName: "Anand Partners",
        primarySourceCategory: "VENDOR",
        source: "OTHER",
      }),
    ).toBe("Anand Partners");
  });

  it("formats Added BY + Source body without applicant PII", () => {
    expect(
      formatNewLeadReceivedNotificationBody({
        addedByLabel: "Chandru",
        sourceLabel: "Meta Lead Ads",
      }),
    ).toBe("Added BY - Chandru. Source: Meta Lead Ads. Open ISSM to review it.");
  });
});
