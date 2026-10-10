import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement dashboard command center", () => {
  const page = read("src/app/(protected)/placements/dashboard/page.tsx");
  const service = read("src/server/services/placement/dashboard-summary.ts");
  const ui = read("src/components/placement/placement-role-summaries.tsx");

  it("loads the command-center dashboard bundle for staff ops", () => {
    expect(page).toContain("getPlacementStaffDashboard");
    expect(page).toContain("dashboard={staffDashboard}");
    expect(service).toContain("export async function getPlacementStaffDashboard");
    expect(service).toContain("PlacementDashboardCompanyRow");
    expect(service).toContain("needsAttention");
    expect(service).toContain("activeHiring");
    expect(service).toContain("upcoming");
  });

  it("keeps company overview on existing company routes without inventing logos", () => {
    expect(ui).toContain("Company Overview");
    expect(ui).toContain("Search Companies");
    expect(ui).toContain("View All Companies");
    expect(ui).toContain("companyFilter");
    expect(ui).toContain('setCompanyFilter("ACTIVE")');
    expect(ui).toContain('setCompanyFilter("ALL")');
    expect(ui).toContain("row.href");
    expect(ui).not.toContain("logoUrl");
    expect(ui).not.toContain("company_logo");
    expect(service).toContain("`${PLACEMENTS_COMPANIES}/${row.id}`");
    expect(service).not.toContain("create table");
  });

  it("scopes active hiring to drive status OPEN and IN_PROGRESS only", () => {
    expect(service).toContain('drive.status === "OPEN" || drive.status === "IN_PROGRESS"');
    expect(ui).toContain("Active Hiring");
    expect(ui).toContain("OPEN");
    expect(ui).toContain("IN_PROGRESS");
    expect(ui).not.toContain("application_audience");
  });

  it("builds needs-attention from reliable existing fields only", () => {
    expect(service).toContain("No participation yet");
    expect(service).toContain("Registration deadline approaching");
    expect(service).toContain("Attendance not marked");
    expect(service).toContain("Offers awaiting processing");
    expect(service).toContain("Joining confirmation pending");
    expect(service).toContain("driveWorkspaceHref");
    expect(service).not.toContain("interview schedule");
    expect(service).not.toContain("calendar");
  });

  it("does not call heavy report fact loaders on the dashboard path", () => {
    expect(service).toContain("countExact");
    expect(service).not.toContain("loadInstitutionFacts");
    expect(service).not.toContain("getPlacementReportDashboardSummary");
    expect(service).not.toContain("collectPlacementCompanyReportRows");
    expect(service).not.toContain("collectPlacementDriveReportRows");
  });

  it("preserves funnel metrics and field references in pipeline section", () => {
    // FunnelStage pipeline items use {item.label} not literal attributes;
    // check the pipeline array definitions and field references
    expect(ui).toContain('"Candidates"');
    expect(ui).toContain('"Participating"');
    expect(ui).toContain('"Final Cleared"');
    expect(ui).toContain("summary.eligibleParticipation");
    expect(ui).toContain("summary.registeredParticipation");
    expect(ui).toContain("summary.finalSelectedParticipation");
    expect(ui).toContain("summary.joined");
    expect(ui).toContain("Positive final result (SELECTED)");
  });

  it("shows Placement Dashboard title and correct subtitle", () => {
    expect(ui).toContain("Placement Dashboard");
    expect(ui).not.toContain("Placement Overview");
    expect(ui).toContain("Monitor recruitment outcomes, offers, joining, and placements.");
  });

  it("has 8 simplified top summary cards with correct labels and destinations", () => {
    expect(ui).toContain('label="Total Participating"');
    expect(ui).toContain('label="Cleared Students"');
    expect(ui).toContain('label="Not Cleared"');
    expect(ui).toContain('label="Pending Results"');
    expect(ui).toContain('label="Offer Letters Received"');
    expect(ui).toContain('label="Offers Accepted"');
    expect(ui).toContain('label="Awaiting Joining"');
    expect(ui).toContain('label="Students Joined"');
    // New fields are referenced
    expect(ui).toContain("summary.notCleared");
    expect(ui).toContain("summary.pendingResults");
    expect(ui).toContain("summary.offerLettersReceived");
  });

  it("includes notCleared, pendingResults, offerLettersReceived in the service", () => {
    expect(service).toContain("notCleared");
    expect(service).toContain("pendingResults");
    expect(service).toContain("offerLettersReceived");
    expect(service).toContain('status: "NOT_SELECTED"');
    expect(service).toContain("countExactSafe");
    expect(service).toContain("offer_letter_received_at");
    expect(service).toContain("Math.max(0, registeredParticipation - finalSelectedParticipation - notCleared)");
  });

  it("includes Overall Placed Students section wired from dashboard page", () => {
    const placedSection = readFileSync(
      path.resolve(process.cwd(), "src/components/placement/placement-overall-placed-section.tsx"),
      "utf8",
    );
    expect(placedSection).toContain("Overall Placed Students");
    expect(placedSection).toContain("Unique Placed Students");
    expect(placedSection).toContain("Total Accepted Offers");
    expect(placedSection).toContain("Joined Students");
    // Grain note: unique vs accepted distinction
    expect(placedSection).toContain("Unique Placed Students counts distinct students");
    expect(placedSection).toContain("Multiple offers per student");
    // Filters
    expect(placedSection).toContain("companyQuery");
    expect(placedSection).toContain("driveQuery");
    expect(placedSection).toContain("deptQuery");
    expect(placedSection).toContain("joiningFilter");
    expect(placedSection).toContain("studentSearch");
    expect(placedSection).toContain("Clear filters");
    // Export CSV
    expect(placedSection).toContain("Export CSV");
    // Table columns
    expect(placedSection).toContain("Student Name");
    expect(placedSection).toContain("Register Number");
    expect(placedSection).toContain("Department");
    expect(placedSection).toContain("Joining Status");
    // Action links to offers with companyId/driveId params
    expect(placedSection).toContain("View");
    expect(placedSection).toContain("PLACEMENTS_OFFERS");
    expect(placedSection).toContain("companyId");
    expect(placedSection).toContain("driveId");
    // No hiring journey links
    expect(placedSection).not.toContain("PLACEMENTS_HIRING_JOURNEY");
    expect(placedSection).not.toContain("/placements/hiring-journey");
  });

  it("dashboard page wires PlacementOverallPlacedSection with correct props", () => {
    expect(page).toContain("PlacementOverallPlacedSection");
    expect(page).toContain("placedRows={staffDashboard.placedRows}");
    expect(page).toContain("uniqueStudentsPlaced={staffDashboard.summary.uniqueStudentsWithAcceptedOffers}");
    expect(page).toContain("totalAcceptedOffers={staffDashboard.summary.acceptedOffers}");
    expect(page).toContain("studentsJoined={staffDashboard.summary.joined}");
    // Page must not have Export CSV text directly
    expect(page).not.toContain("Export CSV");
  });

  it("does not retain Hiring Journey links in summary cards or placed section", () => {
    const placedSection = readFileSync(
      path.resolve(process.cwd(), "src/components/placement/placement-overall-placed-section.tsx"),
      "utf8",
    );
    expect(ui).not.toContain("PLACEMENTS_HIRING_JOURNEY");
    expect(ui).not.toContain("/placements/hiring-journey");
    expect(placedSection).not.toContain("PLACEMENTS_HIRING_JOURNEY");
    expect(page).not.toContain("PLACEMENTS_HIRING_JOURNEY");
  });

  it("service exposes placedRows in PlacementStaffDashboard", () => {
    expect(service).toContain("PlacementOverallPlacedRow");
    expect(service).toContain("placedRows");
    expect(service).toContain("placement_offers");
    expect(service).toContain("ACCEPTED");
    // Unique placed: distinct students with accepted offers (existing field)
    expect(service).toContain("uniqueStudentsWithAcceptedOffers");
  });
});
