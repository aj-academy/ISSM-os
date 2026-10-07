import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  auditAreaFromRecord,
  platformAuditActionLabel,
  sanitizeAuditRecord,
  summarizePlatformAudit,
} from "@/lib/super-admin/audit-display";
import { GSA_KPI_DEFINITIONS, PLATFORM_AUDIT_ACTIONS } from "@/lib/super-admin/kpi-definitions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin Phase 2 — dashboard + audit", () => {
  const dashboardSvc = read("src/server/services/global-admin/dashboard.ts");
  const auditSvc = read("src/server/services/global-admin/audit.ts");
  const dashboardPage = read("src/app/(protected)/super-admin/dashboard/page.tsx");
  const auditPage = read("src/app/(protected)/super-admin/audit/page.tsx");
  const dashboardView = read("src/components/super-admin/dashboard-view.tsx");
  const auditUi = read("src/components/super-admin/audit-workspace.tsx");
  const phase1 = read("src/server/services/global-admin/platform-access.ts");

  it("uses a dedicated Global Super Admin dashboard service (not Academics collision)", () => {
    expect(dashboardSvc).toContain("getGlobalSuperAdminDashboard");
    expect(dashboardSvc).toContain("requireGlobalSuperAdmin");
    expect(dashboardPage).toContain("getGlobalSuperAdminDashboard");
    expect(dashboardPage).not.toContain("getSuperAdminDashboard(");
  });

  it("aggregates distinct KPI counts without N+1 loops", () => {
    expect(dashboardSvc).toContain("Promise.all");
    expect(dashboardSvc).toContain("activeUsers");
    expect(dashboardSvc).toContain("academicsAccess");
    expect(dashboardSvc).toContain("moduleAdmins");
    expect(dashboardSvc).not.toContain("for (const user of users");
    expect(GSA_KPI_DEFINITIONS.totalUsers).toContain("Distinct users");
  });

  it("renders KPI cards, visuals, attention, activity, and quick actions", () => {
    expect(dashboardView).toContain("Total users");
    expect(dashboardView).toContain("User status overview");
    expect(dashboardView).toContain("Module access overview");
    expect(dashboardView).toContain("Needs attention");
    expect(dashboardView).toContain("Recent platform activity");
    expect(dashboardView).toContain("Manage Users");
    expect(dashboardView).toContain("/super-admin/audit");
    expect(dashboardView).toContain("DashboardMetricBars");
    expect(dashboardView).toContain("MetricCard");
    expect(dashboardView).toContain("QuickAction");
  });

  it("audit viewer supports filters, pagination, and detail modal", () => {
    expect(auditPage).toContain("listPlatformAuditLogs");
    expect(auditPage).toContain("guardGlobalSuperAdminRoute");
    expect(auditUi).toContain("Search");
    expect(auditUi).toContain("Action");
    expect(auditUi).toContain("Area");
    expect(auditUi).toContain("Actor");
    expect(auditUi).toContain("From");
    expect(auditUi).toContain("To");
    expect(auditUi).toContain("Previous");
    expect(auditUi).toContain("Next");
    expect(auditUi).toContain("AcademicsLargeModal");
    expect(auditUi).toContain('data-action="VIEW_AUDIT"');
    expect(auditSvc).toContain(".range(from, to)");
    expect(auditSvc).toContain("pageSize");
  });

  it("sanitizes sensitive audit metadata keys", () => {
    const cleaned = sanitizeAuditRecord({
      module: "ACADEMICS",
      password: "x",
      api_key: "y",
      token: "z",
      nested: { secret: "no", ok: "yes" },
    });
    expect(cleaned).toEqual({ module: "ACADEMICS", nested: { ok: "yes" } });
    expect(auditSvc).toContain("sanitizeAuditRecord");
    expect(dashboardSvc).toContain("sanitizeAuditRecord");
  });

  it("maps platform audit actions to business summaries", () => {
    expect(PLATFORM_AUDIT_ACTIONS).toContain("MODULE_ACCESS_GRANTED");
    expect(platformAuditActionLabel("MODULE_ADMIN_ASSIGNED")).toBe("Module Admin assigned");
    expect(
      summarizePlatformAudit({
        action: "MODULE_ACCESS_GRANTED",
        entityType: "user_module_access",
        metadata: { module: "ACADEMICS" },
        targetName: "Riya",
      }),
    ).toContain("Academic Operations");
    expect(
      auditAreaFromRecord({
        action: "MODULE_ACCESS_REVOKED",
        entityType: "user_module_access",
        metadata: { module: "PLACEMENTS" },
      }),
    ).toBe("Placements");
  });

  it("Phase 1 mutations remain audited for dashboard coverage", () => {
    expect(phase1).toContain("MODULE_ACCESS_GRANTED");
    expect(phase1).toContain("MODULE_ACCESS_REVOKED");
    expect(phase1).toContain("USER_STATUS_CHANGED");
    expect(phase1).toContain('rpc("assign_module_admin"');
    expect(phase1).toContain('rpc("revoke_module_admin"');
  });

  it("does not introduce migrations in Phase 2", () => {
    expect(dashboardSvc).not.toContain("create table");
    expect(auditSvc).not.toContain("create table");
  });
});
