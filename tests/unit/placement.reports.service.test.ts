import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement reports service contracts", () => {
  const service = read("src/server/services/placement/reports.ts");
  const authz = read("src/server/authz/placement.ts");
  const dashboardSummary = read("src/server/services/placement/dashboard-summary.ts");
  const moduleLinks = read("src/lib/navigation/module-links.ts");
  const paths = read("src/lib/placement/paths.ts");

  it("gates reporting through Placement operator + reports authz", () => {
    expect(authz).toContain("canViewPlacementReports");
    expect(authz).toContain("assertCanViewPlacementReports");
    expect(service).toContain("requirePlacementOperator");
    expect(service).toContain("assertCanViewPlacementReports");
    expect(service).toContain("createAuthenticatedServerClient");
    expect(service).not.toContain("createServiceRoleClient");
  });

  it("derives institution from session and never accepts client institution authority", () => {
    expect(service).toContain("session.user.institution_id");
    expect(service).toContain("PLACEMENT_REPORT_INSTITUTION_CLIENT_FORBIDDEN");
    expect(service).not.toContain("p_institution_id");
    expect(service).not.toMatch(/\.eq\("institution_id",\s*filters\.institutionId/);
  });

  it("exposes dashboard/company/drive/journey service entry points", () => {
    expect(service).toContain("getPlacementReportDashboardSummary");
    expect(service).toContain("listPlacementCompanyReport");
    expect(service).toContain("listPlacementDriveReport");
    expect(service).toContain("listPlacementStudentJourneyReport");
    expect(service).toContain("published_at");
    expect(service).toContain("finalized_at");
  });

  it("does not mutate P1–P11 or create analytics persistence", () => {
    expect(service).not.toContain('.insert(');
    expect(service).not.toContain('.update(');
    expect(service).not.toContain('.delete(');
    expect(service).not.toContain('.upsert(');
    expect(service).not.toContain("is_placed");
    expect(service).not.toContain("placement_status");
    expect(service).not.toContain("placementRate");
  });

  it("keeps reports route, sidebar, and CSV out of Step 1/2 reporting wiring", () => {
    expect(moduleLinks).not.toContain("Reports");
    expect(paths).not.toContain("reports");
    expect(service).not.toContain("text/csv");
    expect(service).not.toContain("Content-Disposition");
  });

  it("dashboard summary consumes canonical Phase 12 reporting service", () => {
    expect(dashboardSummary).toContain("getPlacementReportDashboardSummary");
    expect(dashboardSummary).not.toContain("listPlacementCompanies");
  });

  it("loads related facts in batched institution-scoped queries (no nested per-row loops)", () => {
    expect(service).toContain("Promise.all");
    expect(service).toContain('.in("drive_id", driveIds)');
    expect(service).toContain('.eq("institution_id", institutionId)');
  });
});
