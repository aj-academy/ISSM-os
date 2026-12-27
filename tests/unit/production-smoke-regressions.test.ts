import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { safeReturnPath } from "@/lib/modules/paths";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8").replace(/\r\n/g, "\n");
}

describe("Production smoke regression contracts", () => {
  it("counts dashboard period leads through the service-role indexed path", () => {
    const intelligence = read("src/server/services/admissions/dashboard-intelligence.ts");
    expect(intelligence).toContain("if (isServiceRoleConfigured())");
    expect(intelligence).toContain("loadServiceLeadReadAccess(institutionId, actorUserId)");
    expect(intelligence).toContain("applyLeadReadAccess(query, access)");
    expect(intelligence.indexOf("loadServiceLeadReadAccess(institutionId, actorUserId)")).toBeLessThan(
      intelligence.indexOf('authenticated.rpc("count_admission_leads_created_in_range"'),
    );
  });

  it("keeps institution timezone on student and faculty empty dashboards", () => {
    const student = read("src/server/services/dashboard/student-dashboard.ts");
    const faculty = read("src/server/services/dashboard/faculty-dashboard.ts");
    expect(student).toContain("timezoneConfigured: todaysMetric.timezoneConfigured");
    expect(student).toContain("count: todaysMetric.timezoneConfigured ? 0 : null");
    expect(faculty).toContain("loadOwnFacultyTodaysClassesMetric(session.user.institution_id)");
    expect(faculty).toContain("return { ...emptyFacultyDashboard(), ...assigned, todaysClasses }");
  });

  it("sends legacy student login URLs to the Academics login page", () => {
    const nextConfig = read("next.config.ts");
    expect(nextConfig).toContain('{ source: "/student/login", destination: "/academics/login", permanent: false }');
    expect(nextConfig).toContain(
      '{ source: "/academics/student/login", destination: "/academics/login", permanent: false }',
    );
    expect(safeReturnPath("/student/login")).toBe("");
    expect(safeReturnPath("/academics/student/login")).toBe("");
    expect(safeReturnPath("/academics/student")).toBe("/academics/student");
  });

  it("lists trash through GSA scope instead of the timing-out restore-code RPC", () => {
    const restore = read("src/server/services/data-protection/lead-restore.ts");
    const workspace = read("src/components/super-admin/data-protection-trash-workspace.tsx");
    expect(restore).toContain("listDeletedLeadsFromScopedArchive");
    expect(restore).toContain('eq("kind", "TEST")');
    expect(restore).toContain("includeUnscoped: false");
    expect(workspace).toContain("{loadError ? null : initial.items.length === 0 ? (");
  });
});
