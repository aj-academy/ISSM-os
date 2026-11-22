import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

function read(relPath: string) {
  return readFileSync(resolve(root, relPath), "utf8");
}

describe("App Speed Optimizations: Dashboard and Applications", () => {
  describe("Route 1: Dashboard (/admissions/dashboard)", () => {
    it("groups the 22 exact-count queries into 2 coordinated waves to eliminate connection contention", () => {
      const reportingSource = read("src/server/services/admissions/reporting/index.ts");
      expect(reportingSource).toContain("// Wave 1: Core executive & pipeline KPIs");
      expect(reportingSource).toContain("// Wave 2: Operational queue & activity counts");
      // Verify both waves are bounded executions
      expect(reportingSource).toMatch(
        /const \[\s*\{ count: totalLeads \},[\s\S]*?\{ count: upcomingInterviews \},\s*intelligenceBase,\s*\] = await Promise\.all\(/,
      );
      expect(reportingSource).toMatch(
        /const \[\s*\{ count: pendingHandovers \},[\s\S]*?\{ count: callbacksDue \},\s*\] = await Promise\.all\(/,
      );
    });

    it("uses request-memoized reference data helpers for dashboard filter chrome", () => {
      const dashboardPage = read("src/app/(protected)/admissions/dashboard/page.tsx");
      expect(dashboardPage).toContain("getInstitutionAdmissionCycles");
      expect(dashboardPage).toContain("getInstitutionProgrammes");
      expect(dashboardPage).toContain("getInstitutionStaffMemberships");
      expect(dashboardPage).toContain("getInstitutionLeadSources");
      // Verifies unmemoized raw supabase calls were replaced
      expect(dashboardPage).not.toContain('supabase.from("admission_cycles")');
      expect(dashboardPage).not.toContain('supabase.from("admission_lead_sources")');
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
