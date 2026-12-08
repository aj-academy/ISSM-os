import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("applications desk speed + clean UI", () => {
  it("defaults the Applications list to a LAST_30_DAYS submitted window", () => {
    const listPage = read("src/app/(protected)/admissions/applications/page.tsx");
    expect(listPage).toContain('"LAST_30_DAYS"');
    expect(listPage).toContain("submittedFrom");
    expect(listPage).toContain("submittedTo");
    expect(listPage).toContain("resolveInstitutionDateRange");
    expect(listPage).toContain("datePreset");
  });

  it("exposes a client page fetch with desk-page route input shape", () => {
    const client = read("src/lib/admissions/applications-page-client.ts");
    expect(client).toContain("/api/admissions/applications/desk-page");
    expect(client).toContain("fetchApplicationsPageClient");
    expect(client).toContain("AbortSignal");

    const route = read("src/app/api/admissions/applications/desk-page/route.ts");
    expect(route).toContain("listApplications");
    expect(route).toContain("datePreset");
    expect(route).toContain("submittedFrom");
    expect(route).toContain("NO_STORE_HEADERS");
  });

  it("keeps Insights closed by default and does not auto-fetch analytics on mount", () => {
    const workspace = read("src/components/admissions/applications-workspace.tsx");
    expect(workspace).toContain("useState(Boolean(analytics))");
    expect(workspace).toContain("if (!insightsOpen || !configured || analytics) return");
    expect(workspace).toContain("fetchApplicationsPageClient");
    expect(workspace).toContain("replaceState");
    expect(workspace).toContain("applications-queue-badges");
    expect(workspace).toContain("applications-insights-toggle");
    expect(workspace).toContain('showQueue={false}');
    expect(workspace).toContain("LAST_30_DAYS");

    const listPage = read("src/app/(protected)/admissions/applications/page.tsx");
    expect(listPage).toContain("deferAnalytics={false}");
  });
});
