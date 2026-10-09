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

  it("preserves metric meanings across summary cards and funnel", () => {
    expect(ui).toContain("label=\"Candidates\"");
    expect(ui).toContain("label=\"Participating\"");
    expect(ui).toContain("label=\"Final Cleared\"");
    expect(ui).toContain("summary.eligibleParticipation");
    expect(ui).toContain("summary.registeredParticipation");
    expect(ui).toContain("summary.finalSelectedParticipation");
    expect(ui).toContain("summary.joined");
    expect(ui).toContain("Positive final result (SELECTED)");
  });
});
