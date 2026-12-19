import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canViewAdmissionsDashboardApplicationMetrics } from "@/lib/admissions/access";
import { ADMISSIONS_STAFF_ROLES } from "@/types/admissions";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("Admissions dashboard application totals", () => {
  it.each(["GLOBAL_SUPER_ADMIN", "SUPER_ADMIN", "MODULE_ADMIN", "ADMISSIONS_ADMIN"])(
    "allows the effective admin role %s",
    (role) => {
      expect(canViewAdmissionsDashboardApplicationMetrics(role)).toBe(true);
    },
  );

  it.each([...ADMISSIONS_STAFF_ROLES.filter((role) => role !== "ADMISSIONS_ADMIN"), "Admin", "Admissions Admin", "", null, undefined])(
    "denies non-admin or unknown effective role %s",
    (role) => {
      expect(canViewAdmissionsDashboardApplicationMetrics(role)).toBe(false);
    },
  );

  it("derives visibility from the server-authorized effective role and passes it through both streams", () => {
    const page = read("src/app/(protected)/admissions/dashboard/page.tsx");
    const metrics = read("src/app/(protected)/admissions/dashboard/dashboard-metrics.tsx");
    const secondary = read("src/components/admissions/command-center-secondary.tsx");
    expect(page).toContain("showApplicationMetrics={canViewAdmissionsDashboardApplicationMetrics(ctx.admissionsRole)}");
    expect(metrics.match(/showApplicationMetrics=\{showApplicationMetrics\}/g)).toHaveLength(3);
    expect(secondary).toContain("showApplicationMetrics={showApplicationMetrics}");
  });

  it("guards totals, fallback cards, pipeline chart, funnel and team application counts on the server", () => {
    const dashboard = read("src/components/admissions/command-center.tsx");
    expect(dashboard).not.toMatch(/^[\s]*["']use client["']/);
    expect(dashboard).toMatch(/showApplicationMetrics \? \(\s*<ExecutiveKPICard\s+label="Submitted Applications"/);
    expect(dashboard).toContain('const visiblePrimaryKpis = showApplicationMetrics');
    expect(dashboard).toContain('primaryKpis.filter((item) => item.label !== "Applications")');
    expect(dashboard).toMatch(/\.\.\.\(showApplicationMetrics\s*\? \[\{\s*label: "Applications"/);
    expect(dashboard).toMatch(/showApplicationMetrics \? \(\s*deferSecondaryCharts && secondaryFunnelSlot/);
    expect(dashboard).toContain("{showApplicationMetrics ? <span>{row.applications} apps</span> : null}");
    expect(dashboard).toContain("shareOf: showApplicationMetrics ? kpis.applications : undefined");
    expect(dashboard).toMatch(/showApplicationMetrics\s*\? formatPct\(conversionPct\)/);
    expect(dashboard).toContain('label="Total Leads"');
    expect(dashboard).toContain('label="Overdue Follow-ups"');
  });
});
