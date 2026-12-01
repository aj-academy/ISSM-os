import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

function read(relPath: string) {
  return readFileSync(resolve(root, relPath), "utf8");
}

describe("App Speed Optimizations: Dashboard and Applications", () => {
  describe("Route 1: Dashboard (/admissions/dashboard)", () => {
    it("loads primary KPIs in one parallel first-paint wave with lead queue RPC", () => {
      const reportingSource = read("src/server/services/admissions/reporting/index.ts");
      expect(reportingSource).toContain('profile: "dashboard"');
      expect(reportingSource).toContain("countLeadQueues(null,");
      expect(reportingSource).toContain("Single first-paint wave");
      expect(reportingSource).toContain("loadDashboardPrimaryIntelligence({");
      // Period intelligence runs inside the same Promise.all as stock/queue counts.
      expect(reportingSource).toMatch(
        /const \[\s*leadQueues,[\s\S]*?intelligenceBase,\s*\] = await Promise\.all\(/,
      );
    });

    it("streams dashboard shell before primary KPI auth/work", () => {
      const dashboardPage = read("src/app/(protected)/admissions/dashboard/page.tsx");
      expect(dashboardPage).toContain("<ShellPageChrome />");
      expect(dashboardPage).toContain("Loading pipeline KPIs…");
      // Top-level page must not await staff guard before Suspense can paint the shell.
      const pageFn = dashboardPage.slice(
        dashboardPage.indexOf("export default async function AdmissionsDashboardPage"),
      );
      expect(pageFn).not.toMatch(
        /await guardAdmissionsStaffRoute\(\);\s*const configured/,
      );
    });

    it("keeps filter option masters off the dashboard critical path", () => {
      const dashboardPage = read("src/app/(protected)/admissions/dashboard/page.tsx");
      const commandCenter = read("src/components/admissions/command-center.tsx");
      const header = read("src/components/admissions/command-center/dashboard-header.tsx");
      expect(dashboardPage).not.toContain("CommandCenterFiltersPanel");
      expect(dashboardPage).not.toContain("getInstitutionAdmissionCycles");
      expect(commandCenter).not.toContain("CommandCenterFiltersPanel");
      expect(commandCenter).not.toContain("AdmissionsBackButton");
      expect(commandCenter).toContain('className="sr-only"');
      expect(header).toContain("CommandCenterFiltersPanel");
      expect(header).toContain("date");
    });

    it("defers secondary analytics from competing with primary metrics", () => {
      const metricsPanel = read("src/app/(protected)/admissions/dashboard/dashboard-metrics.tsx");
      expect(metricsPanel).toContain("SecondaryChartsStreamed");
      expect(metricsPanel).toContain("secondarySlot");
      // Confirms eager secondary promise creation before primary metrics await was removed
      expect(metricsPanel).not.toMatch(
        /const secondaryPromise = streamSecondary[\s\S]*?await getCommandCenterPrimaryMetrics/,
      );
    });

    it("keeps communication health and previous-period counts off the primary critical path", () => {
      const reporting = read("src/server/services/admissions/reporting/index.ts");
      const intelligence = read("src/server/services/admissions/dashboard-intelligence.ts");
      expect(reporting).toContain("includeCommunicationHealth: false");
      expect(intelligence).toContain("loadCommunicationHealth(input.institutionId)");
      // Secondary loads communication health; primary only when explicitly opted in.
      const primaryFn = intelligence.slice(
        intelligence.indexOf("export async function loadDashboardPrimaryIntelligence"),
        intelligence.indexOf("export async function loadDashboardSecondaryIntelligence"),
      );
      expect(primaryFn).toContain("includeCommunicationHealth");
      expect(primaryFn).not.toContain("previousCivilWindow");
      const secondaryFn = intelligence.slice(
        intelligence.indexOf("export async function loadDashboardSecondaryIntelligence"),
        intelligence.indexOf("export async function loadDashboardIntelligence"),
      );
      expect(secondaryFn).toContain("loadCommunicationHealth");
      expect(secondaryFn).toContain("previousPeriodCounts");
    });

    it("streams ShellPageChrome before filter chrome and metrics resolve", () => {
      const dashboardPage = read("src/app/(protected)/admissions/dashboard/page.tsx");
      expect(dashboardPage).toContain("DashboardStream");
      expect(dashboardPage).toMatch(
        /<ShellPageChrome\s*\/>[\s\S]*?<Suspense[\s\S]*DashboardStream/,
      );
    });
  });

  describe("Route 2: Applications (/admissions/applications)", () => {
    it("renders ShellPageChrome immediately with a Suspense streaming boundary and skeleton", () => {
      const applicationsPage = read("src/app/(protected)/admissions/applications/page.tsx");
      expect(applicationsPage).toContain("Suspense");
      expect(applicationsPage).toContain("ApplicationsWorkspaceSkeleton");
      expect(applicationsPage).toContain("ApplicationsWorkspaceLoader");
      expect(applicationsPage).toContain("<ShellPageChrome pageTitle=\"Applications\" />");
      expect(applicationsPage).toMatch(
        /<Suspense fallback={<ApplicationsWorkspaceSkeleton \/>}>[\s\S]*?<ApplicationsWorkspaceLoader/,
      );
    });

    it("uses request-memoized cached reference data for academic filter chrome", () => {
      const applicationsPage = read("src/app/(protected)/admissions/applications/page.tsx");
      expect(applicationsPage).toContain("getInstitutionAdmissionCycles");
      expect(applicationsPage).toContain("getInstitutionAdmissionIntakes");
      expect(applicationsPage).toContain("getInstitutionProgrammes");

      const filterChromeAction = read(
        "src/server/actions/admissions-applications-filter-chrome.ts",
      );
      expect(filterChromeAction).toContain("getInstitutionAdmissionCycles");
      expect(filterChromeAction).toContain("getInstitutionAdmissionIntakes");
      expect(filterChromeAction).toContain("getInstitutionProgrammes");
    });
  });

  describe("Shared Reference Data Caching Module", () => {
    it("ensures reference-data.ts exports cache-wrapped functions with server-only protection", () => {
      const refDataSource = read("src/server/services/admissions/reference-data.ts");
      expect(refDataSource).toContain('"server-only"');
      expect(refDataSource).toContain('import { cache } from "react"');
      expect(refDataSource).toContain("export const getInstitutionAdmissionCycles = cache(");
      expect(refDataSource).toContain("export const getInstitutionAdmissionIntakes = cache(");
      expect(refDataSource).toContain("export const getInstitutionProgrammes = cache(");
      expect(refDataSource).toContain("export const getInstitutionStaffMemberships = cache(");
      expect(refDataSource).toContain("export const getInstitutionLeadSources = cache(");
    });
  });
});
