import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertCanViewPlacementReports,
  canViewPlacementReports,
} from "@/server/authz/placement";
import { AppError } from "@/lib/errors/app-error";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement phase 12 step 2 dashboard integration", () => {
  const dashboardPage = read("src/app/(protected)/placements/dashboard/page.tsx");
  const dashboardSummary = read("src/server/services/placement/dashboard-summary.ts");
  const staffCards = read("src/components/placement/placement-role-summaries.tsx");
  const moduleLinks = read("src/lib/navigation/module-links.ts");
  const paths = read("src/lib/placement/paths.ts");
  const reportsService = read("src/server/services/placement/reports.ts");

  it("uses canonical getPlacementReportDashboardSummary once from dashboard-summary", () => {
    expect(dashboardSummary).toContain("getPlacementReportDashboardSummary");
    expect(dashboardSummary).toContain("getPlacementStaffSummary");
    expect(dashboardPage).toContain("getPlacementStaffSummary");
    expect(dashboardPage).not.toContain("getPlacementReportDashboardSummary");
    expect(staffCards).not.toContain("getPlacementReportDashboardSummary");
    expect(staffCards).not.toContain("listPlacementCompanies");
    expect(staffCards).not.toContain("listPlacementDrives");
    expect(staffCards).not.toContain("from(\"placement_");
  });

  it("does not reimplement Offers Issued as status === PUBLISHED in UI", () => {
    expect(staffCards).not.toMatch(/status\s*===\s*["']PUBLISHED["']/);
    expect(staffCards).toContain("Offers issued");
    expect(staffCards).toContain("published_at set");
    expect(reportsService).toContain("published_at");
  });

  it("renders frozen pipeline and joining metrics from summary fields", () => {
    for (const token of [
      "companyTotal",
      "companyActive",
      "drivesTotal",
      "eligibleParticipation",
      "registeredParticipation",
      "presentParticipation",
      "finalSelectedParticipation",
      "offersIssued",
      "acceptedOffers",
      "awaitingJoining",
      "joined",
      "notJoined",
      "uniqueStudentsWithAcceptedOffers",
      "uniqueStudentsJoined",
    ]) {
      expect(dashboardSummary).toContain(token);
      expect(staffCards).toContain(token);
    }
    expect(staffCards).toContain("Placement Pipeline");
    expect(staffCards).toContain("Joining outcomes");
    expect(staffCards).toContain("Companies");
    expect(staffCards).toContain("Active companies");
    expect(staffCards).toContain("Drives");
    expect(staffCards).toContain("Eligible");
    expect(staffCards).toContain("Registered");
    expect(staffCards).toContain("Present");
    expect(staffCards).toContain("Final selected");
    expect(staffCards).toContain("Accepted");
    expect(staffCards).toContain("Awaiting joining");
    expect(staffCards).toContain("Not joined");
  });

  it("keeps Accepted and Joined distinct and never mislabels Placed", () => {
    expect(staffCards).toContain("acceptedOffers");
    expect(staffCards).toContain("joined");
    expect(staffCards).toMatch(/Accepted[\s\S]*Joined|Joined[\s\S]*Accepted/);
    expect(staffCards).toContain("Joining rows are distinct from accepted offers");
    expect(staffCards).not.toMatch(/\bPlaced Students\b/i);
    expect(staffCards).not.toMatch(/\bPlacement Rate\b/i);
    expect(staffCards).not.toContain("is_placed");
    expect(staffCards).not.toContain("placement_status");
    expect(dashboardSummary).not.toContain("is_placed");
    expect(dashboardSummary).not.toContain("placementRate");
  });

  it("formats zero-denominator rates as N/A", () => {
    expect(staffCards).toContain("formatRate");
    expect(staffCards).toContain('return "N/A"');
    expect(staffCards).toContain("offerAcceptanceRate");
    expect(staffCards).toContain("joiningConversionRate");
    expect(staffCards).toContain("uniqueStudentJoiningRate");
    expect(staffCards).toContain("registrationParticipationRate");
    expect(staffCards).toContain("attendanceParticipationRate");
    expect(staffCards).toContain("finalSelectionConversionRate");
  });

  it("preserves safe loadError empty/error handling and existing structure", () => {
    expect(dashboardSummary).toContain("loadError");
    expect(staffCards).toContain("loadError");
    expect(staffCards).toContain('role="alert"');
    expect(staffCards).toContain("Placement operations");
    expect(staffCards).toContain("Drive lifecycle");
    expect(staffCards).toContain("Workspaces");
    expect(staffCards).toContain("View companies");
    expect(staffCards).toContain("View drives");
    expect(staffCards).toContain("View active drives");
    expect(staffCards).toContain("#E31E24");
    expect(staffCards).toContain("#173B67");
    expect(dashboardPage).toContain("PlacementStaffSummaryCards");
    expect(dashboardPage).toContain('variant={isCoordinator && !isPlacementHead ? "coordinator" : "head"}');
  });

  it("preserves Head/Coordinator shared dashboard and blocks student staff analytics via authz", () => {
    expect(dashboardPage).toContain("isPlacementHead");
    expect(dashboardPage).toContain("isCoordinator");
    expect(dashboardPage).toContain("canManageOps");
    expect(dashboardPage).toContain("STUDENT");
    expect(canViewPlacementReports(["MODULE_ADMIN"])).toBe(true);
    expect(canViewPlacementReports(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canViewPlacementReports(["STUDENT"])).toBe(false);
    expect(canViewPlacementReports([])).toBe(false);
    expect(() => assertCanViewPlacementReports(["STUDENT"])).toThrow(AppError);
    expect(() => assertCanViewPlacementReports(["FACULTY"])).toThrow(AppError);
  });

  it("does not introduce Reports route, sidebar, or CSV export", () => {
    expect(moduleLinks).not.toMatch(/Reports/);
    expect(paths).not.toContain("reports");
    expect(dashboardPage).not.toContain("/placements/reports");
    expect(staffCards).not.toContain("Export");
    expect(staffCards).not.toContain("CSV");
    expect(staffCards).not.toContain("Download");
  });

  it("preserves pipeline grain warning copy", () => {
    expect(staffCards).toContain("Participation stages use student×drive counts");
    expect(staffCards).toContain("offers and joining use row counts");
  });
});
