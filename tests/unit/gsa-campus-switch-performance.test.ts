import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { shouldSkipCampusRouterRefresh } from "@/lib/campus/campus-switch-refresh";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("GSA campus-switch performance contracts", () => {
  it("skips full RSC refresh on SoftDesk and GSA Users/Dashboard routes", () => {
    expect(shouldSkipCampusRouterRefresh("/super-admin/dashboard")).toBe(true);
    expect(shouldSkipCampusRouterRefresh("/super-admin")).toBe(true);
    expect(shouldSkipCampusRouterRefresh("/super-admin/users")).toBe(true);
    expect(shouldSkipCampusRouterRefresh("/super-admin/users?page=2")).toBe(true);
    expect(shouldSkipCampusRouterRefresh("/academics/admin")).toBe(true);
    expect(shouldSkipCampusRouterRefresh("/academics/admin/students")).toBe(true);
    expect(shouldSkipCampusRouterRefresh("/academics/admin/timetable")).toBe(true);
    expect(shouldSkipCampusRouterRefresh("/coordinator/attendance")).toBe(false);
    expect(shouldSkipCampusRouterRefresh("/faculty/dashboard")).toBe(false);
    expect(shouldSkipCampusRouterRefresh("/super-admin/data")).toBe(false);
    expect(shouldSkipCampusRouterRefresh("/super-admin/campuses")).toBe(false);
    expect(shouldSkipCampusRouterRefresh("/placements/dashboard")).toBe(false);
  });

  it("wires CampusSelector to route-aware refresh and campus-changed events", () => {
    const selector = read("src/components/layout/campus-selector.tsx");
    expect(selector).toContain("shouldSkipCampusRouterRefresh");
    expect(selector).toContain("refreshAfterCampusSwitch");
    expect(selector).toContain("CAMPUS_CHANGED_EVENT");
    expect(selector).toContain('fetch("/api/campus-view"');
    // Failures still force a full refresh so chrome reconverges.
    expect(selector).toContain("clearAllSoftDeskCaches()");
    expect(selector).toMatch(/if \(!result\.ok\)[\s\S]*router\.refresh\(\)/);
  });

  it("passes campusView from GSA layout like Academics Admin (no shell double-fetch)", () => {
    const gsaLayout = read("src/app/(protected)/super-admin/layout.tsx");
    const academicsLayout = read("src/app/(protected)/academics/admin/layout.tsx");
    expect(gsaLayout).toContain("loadDashboardCampusView");
    expect(gsaLayout).toContain("listAuthorizedModules");
    expect(gsaLayout).toContain("campusView={campusView}");
    expect(gsaLayout).toContain("authorizedModules={authorizedModules}");
    expect(academicsLayout).toContain("campusView={campusView}");
  });

  it("soft-desks GSA dashboard KPIs and defers secondary platform panels", () => {
    const page = read("src/app/(protected)/super-admin/dashboard/page.tsx");
    const desk = read("src/components/super-admin/dashboard-desk.tsx");
    const overviewApi = read("src/app/api/super-admin/dashboard/overview/route.ts");
    const secondaryApi = read("src/app/api/super-admin/dashboard/secondary/route.ts");
    const dashboardSvc = read("src/server/services/global-admin/dashboard.ts");

    expect(page).toContain("SuperAdminDashboardDesk");
    expect(page).toContain("getGlobalSuperAdminDashboard");
    expect(page).not.toContain("getPlatformDataOverview");
    expect(page).not.toContain("getPlatformStorageOverview");

    expect(desk).toContain("CAMPUS_CHANGED_EVENT");
    expect(desk).toContain("/api/super-admin/dashboard/overview");
    expect(desk).toContain("/api/super-admin/dashboard/secondary");
    expect(desk).toContain("Never show previous-campus KPIs");
    expect(desk).toContain("SoftDeskPageCache");

    expect(overviewApi).toContain("getGlobalSuperAdminDashboard");
    expect(secondaryApi).toContain("getPlatformDataOverview");
    expect(secondaryApi).toContain("getPlatformStorageOverview");
    expect(secondaryApi).toContain("Promise.allSettled");

    expect(dashboardSvc).toContain("expectedCampusId");
    expect(dashboardSvc).toContain("expectAllCampuses");
    expect(dashboardSvc).toContain("mapLimited");
    expect(dashboardSvc).toContain('.in("user_id", chunk)');
  });

  it("keeps GSA Users directory independent of sidebar campus cookie", () => {
    const access = read("src/server/services/global-admin/platform-access.ts");
    const listSection = access.slice(
      access.indexOf("export async function listOperationalPlatformUsers"),
      access.indexOf("export async function getPlatformUserDetail"),
    );
    expect(listSection).toContain("const campusId: string | null = null");
    expect(listSection).toContain("await listActiveCampuses()");
    expect(listSection).not.toContain("await selectedOperationalCampusId()");
    expect(listSection).toContain("campusFilter");
  });

  it("handles All-campus SoftDesk override on Academics admin desk", () => {
    const desk = read("src/components/dashboard/admin-dashboard-desk.tsx");
    expect(desk).toContain('detail && "campusId" in detail');
    expect(desk).toContain("detail.campusId ?? \"\"");
    expect(desk).toContain("campusOverride.value || null");
  });
});
