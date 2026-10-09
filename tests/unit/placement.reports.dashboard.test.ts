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
  const reportsService = read("src/server/services/placement/reports.ts");

  it("uses head-count staff summary (not full report facts) from dashboard-summary", () => {
    expect(dashboardSummary).toContain("countExact");
    expect(dashboardSummary).toContain("getPlacementStaffSummary");
    expect(dashboardSummary).toContain("getPlacementStaffDashboard");
    expect(dashboardSummary).not.toContain("getPlacementReportDashboardSummary");
    expect(dashboardSummary).not.toContain("loadInstitutionFacts");
    expect(dashboardPage).toContain("getPlacementStaffDashboard");
    expect(dashboardPage).not.toContain("getPlacementReportDashboardSummary");
    expect(staffCards).not.toContain("getPlacementReportDashboardSummary");
    expect(staffCards).not.toContain("listPlacementCompanies");
    expect(staffCards).not.toContain("listPlacementDrives");
    expect(staffCards).not.toContain('from("placement_');
    expect(reportsService).toContain("getPlacementReportDashboardSummary");
  });

  it("does not reimplement Offers Issued as status === PUBLISHED in UI", () => {
    expect(staffCards).not.toMatch(/status\s*===\s*["']PUBLISHED["']/);
    expect(staffCards).toContain("Offers issued");
    expect(staffCards).not.toContain("published_at");
    expect(reportsService).toContain("published_at");
  });

  it("renders command-center metrics from summary fields with accurate labels", () => {
    for (const token of [
      "companyTotal",
      "companyActive",
      "drivesTotal",
      "drivesCompleted",
      "drivesCancelled",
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
    expect(staffCards).toContain("Placement Overview");
    expect(staffCards).toContain("Company Overview");
    expect(staffCards).toContain("Recruitment Pipeline");
    expect(staffCards).toContain("Active Hiring");
    expect(staffCards).toContain("Upcoming Recruitment");
    expect(staffCards).toContain("Needs Attention");
    expect(staffCards).toContain("Joining outcomes");
    expect(staffCards).toContain("Companies");
    expect(staffCards).toContain("Active Drives");
    expect(staffCards).toContain("Candidates");
    expect(staffCards).toContain("Participating");
    expect(staffCards).toContain("Present");
    expect(staffCards).toContain("Final Cleared");
    expect(staffCards).toContain("Accepted");
    expect(staffCards).toContain("Awaiting joining");
    expect(staffCards).toContain("Not joined");
    expect(staffCards).toContain("Search Companies");
    expect(staffCards).toContain("View All Companies");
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

  it("preserves safe loadError empty/error handling and command-center structure", () => {
    expect(dashboardSummary).toContain("loadError");
    expect(staffCards).toContain("loadError");
    expect(staffCards).toContain('role="alert"');
    expect(staffCards).toContain("Drive Lifecycle");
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

  it("does not introduce CSV export on the dashboard", () => {
    expect(dashboardPage).not.toContain("Export CSV");
    expect(staffCards).not.toContain("Export");
    expect(staffCards).not.toContain("CSV");
    expect(staffCards).not.toContain("Download");
  });

  it("preserves pipeline grain warning copy", () => {
    expect(staffCards).toContain("Counts of students in drives. Offers and joining count records.");
    expect(staffCards).not.toContain("student×drive");
  });

  it("keeps Candidates distinct from Participating and Final Cleared from Accepted", () => {
    expect(staffCards).toContain("eligibleParticipation");
    expect(staffCards).toContain("registeredParticipation");
    expect(staffCards).toContain("finalSelectedParticipation");
    expect(staffCards).toContain("Positive final result (SELECTED)");
    expect(dashboardSummary).toContain('status: "REGISTERED"');
    expect(dashboardSummary).toContain('status: "SELECTED"');
    expect(dashboardSummary).toContain('status: "JOINED"');
  });

  it("includes full drive lifecycle statuses including completed and cancelled", () => {
    expect(staffCards).toContain("DRAFT");
    expect(staffCards).toContain("OPEN");
    expect(staffCards).toContain("REGISTRATION_CLOSED");
    expect(staffCards).toContain("IN_PROGRESS");
    expect(staffCards).toContain("COMPLETED");
    expect(staffCards).toContain("CANCELLED");
    expect(dashboardSummary).toContain("drivesCompleted");
    expect(dashboardSummary).toContain("drivesCancelled");
  });
});
