import { describe, expect, it } from "vitest";
import {
  HISTORICAL_UNKNOWN_CONTRIBUTOR,
  buildLeadContributionAttribution,
  resolveLeadCreationMethodCode,
} from "@/lib/admissions/lead-contribution-attribution";

describe("lead contribution attribution", () => {
  it("shows staff full name for manual entry", () => {
    const view = buildLeadContributionAttribution({
      createdBy: "user-1",
      createdByName: "Priya Sharma",
      externalFormOrCampaign: "STAFF_MANUAL",
      source: "WALK_IN",
      sourceLabel: "Walk-in",
    });
    expect(view.addedByLabel).toBe("Priya Sharma");
    expect(view.creationMethodCode).toBe("MANUAL_ENTRY");
    expect(view.sourceVendorLabel).toBe("Walk-in");
  });

  it("shows import uploader without inventing names", () => {
    const view = buildLeadContributionAttribution({
      uploadedByName: "Admissions Officer",
      externalProvider: "MANUAL_IMPORT",
      externalFormOrCampaign: "collegedunia-leads.xlsx",
      primarySourceName: "Collegedunia",
      primarySourceCategory: "VENDOR",
      source: "COLLEGEDUNIA",
    });
    expect(view.addedByLabel).toBe("Admissions Officer");
    expect(view.creationMethodCode).toBe("EXCEL_IMPORT");
    expect(view.sourceVendorLabel).toBe("Collegedunia");
  });

  it("attributes API integrations to the provider, not staff", () => {
    const view = buildLeadContributionAttribution({
      externalProvider: "COLLEGEDUNIA",
      primarySourceName: "Collegedunia",
      source: "COLLEGEDUNIA",
    });
    expect(view.addedByLabel).toBe("Collegedunia");
    expect(view.creationMethodCode).toBe("COLLEGEDUNIA");
  });

  it("uses historical fallback when no reliable evidence exists", () => {
    const view = buildLeadContributionAttribution({
      source: "OTHER",
      sourceLabel: "Other",
    });
    expect(view.addedByLabel).toBe(HISTORICAL_UNKNOWN_CONTRIBUTOR);
    expect(view.creationMethodCode).toBe("UNKNOWN");
  });

  it("maps website and ads providers", () => {
    expect(
      resolveLeadCreationMethodCode({ externalProvider: "WEBSITE_API" }),
    ).toBe("WEBSITE");
    expect(
      resolveLeadCreationMethodCode({ externalProvider: "META_LEAD_ADS" }),
    ).toBe("META_ADS");
    expect(
      resolveLeadCreationMethodCode({
        externalProvider: "MANUAL_IMPORT",
        externalFormOrCampaign: "vendors.csv",
      }),
    ).toBe("CSV_IMPORT");
  });

  it("does not confuse assignee with contributor", () => {
    const view = buildLeadContributionAttribution({
      createdByName: "Uploader Name",
      externalFormOrCampaign: "STAFF_MANUAL",
      sourceLabel: "Referral",
    });
    // Assignee is intentionally not an input — contribution stays on uploader.
    expect(view.addedByLabel).toBe("Uploader Name");
    expect(view.addedByLabel).not.toBe("Counsellor Name");
  });
});
