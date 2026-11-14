import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  placementsAdminNavLinks,
  placementsCoordinatorNavLinks,
  placementsStudentNavLinks,
} from "@/lib/navigation/module-links";
import { PLACEMENTS_REPORTS } from "@/lib/placement/paths";
import {
  parsePlacementReportsPageQuery,
  placementReportsHref,
} from "@/lib/placement/reports-page-query";
import {
  assertCanViewPlacementReports,
  canViewPlacementReports,
} from "@/server/authz/placement";
import { AppError } from "@/lib/errors/app-error";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement phase 12 step 3 reports workspace", () => {
  const page = read("src/app/(protected)/placements/reports/page.tsx");
  const workspace = read("src/components/placement/reports-workspace.tsx");
  const paths = read("src/lib/placement/paths.ts");
  const moduleLinks = read("src/lib/navigation/module-links.ts");
  const dashboardCards = read("src/components/placement/placement-role-summaries.tsx");
  const dashboardSummary = read("src/server/services/placement/dashboard-summary.ts");

  it("protects /placements/reports with staff Placement roles", () => {
    expect(paths).toContain('PLACEMENTS_REPORTS = "/placements/reports"');
    expect(page).toContain("guardModuleRoleRoute");
    expect(page).toContain("PLACEMENT_COORDINATOR");
    expect(page).toContain("MODULE_ADMIN");
    expect(page).toContain("GLOBAL_SUPER_ADMIN");
    expect(page).toContain("loadPlacementReportsScreen");
    const reports = read("src/server/services/placement/reports.ts");
    expect(reports).toContain("listPlacementCompanyReport");
    expect(reports).toContain("listPlacementDriveReport");
    expect(reports).toContain("listPlacementStudentJourneyReport");
    expect(canViewPlacementReports(["MODULE_ADMIN"])).toBe(true);
    expect(canViewPlacementReports(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canViewPlacementReports(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canViewPlacementReports(["STUDENT"])).toBe(false);
    expect(canViewPlacementReports([])).toBe(false);
    expect(() => assertCanViewPlacementReports(["STUDENT"])).toThrow(AppError);
    expect(() => assertCanViewPlacementReports(["FACULTY"])).toThrow(AppError);
  });

  it("adds Reports to Head/Coordinator sidebar only", () => {
    expect(placementsAdminNavLinks.some((l) => l.key === "placement-reports")).toBe(true);
    expect(placementsCoordinatorNavLinks.some((l) => l.key === "placement-reports")).toBe(true);
    expect(placementsAdminNavLinks.map((l) => l.label)).toEqual([
      "Dashboard",
      "Student Data",
      "Companies",
      "Placement Drives",
      "Offers & Joining",
      "Reports",
      "Team",
    ]);
    expect(placementsCoordinatorNavLinks.map((l) => l.label)).toEqual([
      "Dashboard",
      "Student Data",
      "Companies",
      "Placement Drives",
      "Offers & Joining",
      "Reports",
    ]);
    expect(placementsCoordinatorNavLinks.some((l) => l.label === "Team")).toBe(false);
    expect(placementsStudentNavLinks.some((l) => /reports/i.test(l.key))).toBe(false);
    expect(placementsStudentNavLinks.some((l) => /reports/i.test(l.label))).toBe(false);
    expect(moduleLinks).toContain("PLACEMENTS_REPORTS");
  });

  it("defaults to company-wise and falls back on invalid report type", () => {
    expect(parsePlacementReportsPageQuery({}).report).toBe("companies");
    expect(parsePlacementReportsPageQuery({ report: "drives" }).report).toBe("drives");
    expect(parsePlacementReportsPageQuery({ report: "students" }).report).toBe("students");
    expect(parsePlacementReportsPageQuery({ report: "nope" }).report).toBe("companies");
    expect(parsePlacementReportsPageQuery({ pageSize: 500 }).pageSize).toBe(100);
    expect(parsePlacementReportsPageQuery({}).pageSize).toBe(25);
    expect(
      placementReportsHref({
        basePath: PLACEMENTS_REPORTS,
        report: "drives",
        page: 2,
        pageSize: 20,
      }),
    ).toBe("/placements/reports?report=drives&page=2&pageSize=20");
  });

  it("renders company/drive/student tables from canonical services without UI aggregation", () => {
    const reports = read("src/server/services/placement/reports.ts");
    expect(page).toContain("loadPlacementReportsScreen");
    expect(reports).toContain('input.report === "companies"');
    expect(reports).toContain('input.report === "drives"');
    expect(workspace).toContain("Company-wise report");
    expect(workspace).toContain("Drive-wise report");
    expect(workspace).toContain("Student Journey report");
    expect(workspace).toContain("eligible_students");
    expect(workspace).toContain("offers_issued");
    expect(workspace).toContain("awaiting_joining");
    expect(workspace).toContain("offer_count");
    expect(workspace).toContain("register_number");
    expect(workspace).not.toContain("listPlacementCompanies");
    expect(workspace).not.toContain("from(\"placement_");
    expect(workspace).not.toContain("published_at IS NOT NULL");
    expect(workspace).not.toMatch(/status\s*===\s*["']PUBLISHED["']/);
  });

  it("preserves multiple offers and blocks global placement status", () => {
    expect(workspace).toContain("Multiple offers are preserved");
    expect(workspace).toContain("OfferDetailModal");
    expect(workspace).toContain("offer.offer_id");
    expect(workspace).toContain("PlacementOfferStatusBadge");
    expect(workspace).toContain("PlacementJoiningStatusBadge");
    expect(workspace).not.toMatch(/\bPlaced Students\b/i);
    expect(workspace).not.toContain("is_placed");
    expect(workspace).not.toContain("placement_status");
    expect(workspace).not.toContain("winning offer");
  });

  it("wires pagination to URL/backend and provides empty/error states", () => {
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain('mode="server"');
    expect(workspace).toContain("issm-placements-directory");
    expect(workspace).toContain("serverTotal={server.total}");
    expect(workspace).toContain("onServerQueryChange={server.onQueryChange}");
    expect(workspace).toContain("placementReportsHref");
    expect(workspace).not.toContain("DataTablePagination");
    expect(workspace).not.toContain("<PlacementTable");
    expect(page).toContain("placementReportServiceInput(query)");
    expect(workspace).toContain("No companies available for this report.");
    expect(workspace).toContain("No placement drives available.");
    expect(workspace).toContain("No student placement journeys found.");
    expect(workspace).toContain("Unable to load report");
    expect(page).toContain("loadError");
  });

  it("keeps boundaries: Excel and CSV downloads, no PDF, no dashboard redesign, no DB work", () => {
    expect(workspace).toContain("Download Report");
    expect(workspace).toContain("Excel (.xlsx)");
    expect(workspace).toContain("CSV (.csv)");
    expect(workspace).toContain("Download All Reports");
    expect(workspace).not.toContain("Export PDF");
    expect(dashboardCards).toContain("Recruitment Pipeline");
    expect(dashboardSummary).toContain("countExact");
    expect(dashboardSummary).toContain("getPlacementStaffDashboard");
    expect(dashboardSummary).not.toContain("getPlacementReportDashboardSummary");
    expect(dashboardSummary).not.toContain("loadInstitutionFacts");
    expect(page).not.toContain('.insert(');
    expect(workspace).not.toContain('.insert(');
  });

  it("step 5: Download uses active report filters without page/institutionId", () => {
    expect(workspace).toContain("placementReportExportHref");
    expect(workspace).toContain("${exportHref}&format=${format}");
    expect(workspace).not.toContain("institutionId");
  });

  it("step 4: labelled URL-backed filters, clear action, filtered empty state, drill-downs", () => {
    expect(workspace).toContain('role="search"');
    expect(workspace).toContain("Drive date from");
    expect(workspace).toContain("Drive date to");
    expect(workspace).toContain("Company status");
    expect(workspace).toContain("Offer status");
    expect(workspace).toContain("Joining status");
    expect(workspace).toContain('type="submit"');
    expect(workspace).toContain("router.push");
    expect(workspace).toContain("page: 1");
    expect(workspace).toContain("Clear filters");
    expect(workspace).toContain("No results match the current filters.");
    expect(workspace).toContain("View Drives");
    expect(workspace).toContain("View Students");
    expect(workspace).toContain("PLACEMENT_ROW_ACTION");
    expect(workspace).toContain("placementReportSwitchHref");
    expect(workspace).toContain("Invalid drive date range");
    expect(workspace).not.toContain("institutionId");
    expect(page).not.toContain("institutionId");
    expect(page).toContain("listPlacementReportFilterOptions");
    expect(page).toContain("query.dateError");
    expect(workspace).not.toMatch(/\.sort\(/);
  });

  it("uses accessible report tabs and existing status badges", () => {
    expect(workspace).toContain('role="tablist"');
    expect(workspace).toContain('role="tab"');
    expect(workspace).toContain("aria-selected");
    expect(workspace).toContain("PlacementDriveStatusBadge");
    expect(workspace).toContain("PlacementRegistrationStatusBadge");
    expect(workspace).toContain("PlacementAttendanceStatusBadge");
    expect(workspace).toContain("PlacementFinalSelectionResultBadge");
  });
});
