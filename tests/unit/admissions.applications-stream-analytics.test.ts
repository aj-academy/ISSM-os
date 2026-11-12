import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

describe("Applications page streams ops analytics off the list critical path", () => {
  it("awaits listApplications in the page but not getApplicationsOperationsAnalytics", () => {
    const page = fs.readFileSync(
      path.join(ROOT, "src/app/(protected)/admissions/applications/page.tsx"),
      "utf8",
    );
    expect(page).toContain("listApplications");
    expect(page).toContain("ApplicationsAnalyticsPanel");
    expect(page).toContain("analyticsSlot");
    expect(page).not.toMatch(/await\s+getApplicationsOperationsAnalytics\s*\(/);
    expect(page).not.toMatch(/getApplicationsOperationsAnalytics\s*\(/);
    expect(page).not.toContain("<Suspense");
  });

  it("defers analytics to a client panel + authenticated server action", () => {
    const panel = fs.readFileSync(
      path.join(ROOT, "src/components/admissions/applications-analytics-panel.tsx"),
      "utf8",
    );
    const action = fs.readFileSync(
      path.join(ROOT, "src/server/actions/admissions-applications-analytics.ts"),
      "utf8",
    );
    expect(panel).toContain('"use client"');
    expect(panel).toContain("loadApplicationsOperationsAnalyticsAction");
    expect(panel).toContain("ApplicationsOpsAnalyticsView");
    expect(action).toContain('"use server"');
    expect(action).toContain("getApplicationsOperationsAnalytics");
  });

  it("layout overlaps dashboard context and authorized modules", () => {
    const layout = fs.readFileSync(
      path.join(ROOT, "src/app/(protected)/admissions/layout.tsx"),
      "utf8",
    );
    expect(layout).toContain("Promise.all");
    expect(layout).toContain("getAdmissionsDashboardContext");
    expect(layout).toContain("listAuthorizedModules");
  });

  it("post-login scopes destination probes for module entry and overlaps admissions checks", () => {
    const landing = fs.readFileSync(
      path.join(ROOT, "src/server/authz/post-login-landing.ts"),
      "utf8",
    );
    expect(landing).toContain('entryModule !== "SMART"');
    expect(landing).toContain("listActiveAdmissionsStaffRoles");
    expect(landing).toContain("userHasRequestedModuleRole");
    expect(landing).toMatch(
      /const \[staffRoles, isModuleAdmin\] = await Promise\.all\(/,
    );
  });

  it("default listApplications path defers loadBusinessJourneySnapshots", () => {
    const source = fs.readFileSync(
      path.join(ROOT, "src/server/services/admissions/applications.ts"),
      "utf8",
    );
    const enrich = fs.readFileSync(
      path.join(ROOT, "src/server/actions/admissions-applications-journey-enrich.ts"),
      "utf8",
    );
    // Journey-filter path still enriches server-side; default return must not.
    const marker = "Default list path: return the page immediately";
    expect(source).toContain(marker);
    const afterMarker = source.slice(source.indexOf(marker));
    const nextFn = afterMarker.indexOf("\nexport async function getApplication");
    const defaultSlice = afterMarker.slice(0, nextFn);
    expect(defaultSlice).not.toContain("loadBusinessJourneySnapshots");
    expect(enrich).toContain("loadBusinessJourneySnapshots");
    expect(enrich).toContain("enrichApplicationsJourneyAction");
  });
});
