import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

describe("Performance whole-app speed — query shape", () => {
  it("admissions dashboard streams metrics after parallel context/filter loads", () => {
    const src = read("src/app/(protected)/admissions/dashboard/page.tsx");
    const metrics = read("src/app/(protected)/admissions/dashboard/dashboard-metrics.tsx");
    expect(src).toContain("getAdmissionsDashboardContext");
    expect(src).toContain("Suspense");
    expect(src).toContain("DashboardStream");
    expect(src).toContain("DashboardMetricsPanel");
    expect(metrics).toContain("getCommandCenterPrimaryMetrics");
    expect(metrics).toContain("getCommandCenterSecondaryMetrics");
    expect(src).not.toContain("CommandCenterFiltersPanel");
    expect(src).not.toMatch(
      /await getAdmissionsDashboardContext[\s\S]*await getCommandCenterMetrics/,
    );
  });

  it("drive round roster batches candidates and decisions instead of per-stage awaits", () => {
    const src = read("src/server/services/placement/drive-round-roster.ts");
    expect(src).toContain('.in("stage_id", stageIds)');
    expect(src).toContain("Promise.all([");
    expect(src).not.toContain("listPlacementSelectionCandidates(stage.id)");
    expect(src).not.toContain("listPlacementSelectionDecisions(stage.id)");
  });

  it("placement staff summary uses head counts instead of full report facts", () => {
    const src = read("src/server/services/placement/dashboard-summary.ts");
    expect(src).toContain("countExact");
    expect(src).toContain('{ count: "exact", head: true }');
    expect(src).not.toContain("getPlacementReportDashboardSummary");
    expect(src).not.toContain("listPlacementDrives");
    expect(src).not.toMatch(
      /\.from\("placement_eligibility_snapshots"\)\s*\.select\("drive_id, student_id/,
    );
  });

  it("admission offer lists do not per-row RPC for logical expiry", () => {
    const src = read("src/server/services/admissions/offers.ts");
    const listStart = src.indexOf("export async function listOffers");
    const listEnd = src.indexOf("export async function listApplicationOffers");
    const listFn = src.slice(listStart, listEnd);
    expect(listFn).toContain("isAdmissionOfferLogicallyExpired");
    expect(listFn).not.toContain("applyLogicalExpiry");
    expect(listFn).not.toContain("admission_offer_apply_logical_expiry");
  });

  it("lead list select avoids star overfetch", () => {
    const src = read("src/server/services/admissions/leads.ts");
    expect(src).toContain("const LEAD_LIST_SELECT");
    const start = src.indexOf("const LEAD_LIST_SELECT");
    const end = src.indexOf("`;", start);
    const block = src.slice(start, end);
    expect(block).not.toMatch(/^\s*\*/m);
    expect(block).toContain("lead_number");
    expect(block).toContain("first_name");
  });

  it("shell streams notification bell so unread count does not block chrome", () => {
    const shell = read("src/components/layout/dashboard-shell.tsx");
    const bell = read("src/components/notifications/notification-bell.tsx");
    const api = read("src/app/api/notifications/route.ts");
    expect(shell).toContain("NotificationBell");
    expect(shell).not.toMatch(/await[\s\S]{0,80}[Nn]otif/);
    expect(bell).toMatch(/["']use client["']/);
    expect(bell).toContain("/api/academics/notifications/unread-count");
    expect(bell).toContain("useEffect");
    // Security contract preserved: count still comes from auth-gated own inbox API.
    expect(api).toContain("listOwnNotificationsPaginated");
  });

  it("hot list routes have loading boundaries", () => {
    for (const file of [
      "src/app/(protected)/admissions/leads/loading.tsx",
      "src/app/(protected)/admissions/applications/loading.tsx",
      "src/app/(protected)/admissions/offers/loading.tsx",
      "src/app/(protected)/placements/companies/loading.tsx",
      "src/app/(protected)/placements/drives/loading.tsx",
    ]) {
      const src = read(file);
      expect(
        /aria-busy|OpsListPageSkeleton|AdmissionsPageSkeleton|AdmissionsLoadingState|AdmissionsRoutePending|IssmLoader|OpsDashboardSkeleton|OpsReportSkeleton/.test(
          src,
        ),
      ).toBe(true);
    }
  });

  it("client placement workspaces defer search filtering", () => {
    const offers = read("src/components/placement/offers-workspace.tsx");
    expect(offers).toContain("IssmDataTable");
    expect(offers).toContain("setTimeout(run, 250)");
    expect(offers).not.toContain("useDeferredValue");

    const joinings = read("src/components/placement/joinings-workspace.tsx");
    expect(joinings).toContain("IssmDataTable");
    expect(joinings).not.toContain("useDeferredValue");

    const finalSelection = read("src/components/placement/final-selection-workspace.tsx");
    expect(finalSelection).toContain("IssmDataTable");
    expect(finalSelection).toContain("checkedIds");
    expect(finalSelection).not.toContain("useDeferredValue");
  });
});
