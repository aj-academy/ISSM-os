import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function walkPages(dir: string): string[] {
  const absolute = path.resolve(process.cwd(), dir);
  const out: string[] = [];
  for (const entry of readdirSync(absolute)) {
    const full = path.join(absolute, entry);
    if (statSync(full).isDirectory()) out.push(...walkPages(path.relative(process.cwd(), full)));
    else if (entry === "page.tsx") out.push(path.relative(process.cwd(), full).replace(/\\/g, "/"));
  }
  return out;
}

describe("Super Admin — Academics UI parity", () => {
  const layout = read("src/app/(protected)/super-admin/layout.tsx");
  const loading = read("src/app/(protected)/super-admin/loading.tsx");
  const pageShell = read("src/components/layout/global-super-admin-page-shell.tsx");
  const dashShell = read("src/components/layout/dashboard-shell.tsx");
  const links = read("src/lib/navigation/global-super-admin-links.ts");
  const iconMap = read("src/components/layout/admissions-nav-icon.tsx");
  const dashboard = read("src/components/super-admin/dashboard-view.tsx");
  const actions = read("src/components/super-admin/super-admin-icon-action.tsx");
  const academicsLayout = read("src/app/(protected)/academics/admin/layout.tsx");

  it("uses a persistent Academics-style layout shell", () => {
    expect(layout).toContain("DashboardShell");
    expect(layout).toContain("suppressPageTitle");
    expect(layout).toContain('roleLabel="Global Super Admin"');
    expect(layout).toContain("guardGlobalSuperAdminRoute");
    expect(academicsLayout).toContain("DashboardShell");
    expect(academicsLayout).toContain("suppressPageTitle");
  });

  it("enables Academics CRM chrome for Global Super Admin without changing Academics Admin roleLabel", () => {
    expect(dashShell).toContain('roleLabel === "Global Super Admin"');
    expect(dashShell).toContain("academicAdminChrome");
    expect(academicsLayout).toContain('roleLabel="Admin"');
  });

  it("child pages do not remount DashboardShell", () => {
    for (const file of walkPages("src/app/(protected)/super-admin")) {
      if (file.endsWith("layout.tsx")) continue;
      const src = read(file);
      expect(src, file).not.toContain("DashboardShell");
    }
  });

  it("uses Lucide nav icons and Academics accordion groups", () => {
    expect(links).toContain('icon: "LayoutDashboard"');
    expect(links).toContain('group: "Platform"');
    expect(links).toContain('group: "Governance"');
    expect(links).toContain('group: "Storage"');
    expect(links).not.toContain('group: "System"');
    expect(links).not.toContain('icon: "⌂"');
    expect(links).not.toContain('key: "settings"');
    expect(links).toContain('key: "organization"');
    expect(iconMap).toContain("ScrollText");
    expect(iconMap).toContain("Trash2");
    expect(iconMap).toContain("Building2");
  });

  it("content loading is skeleton-only (shell stays mounted)", () => {
    expect(loading).toContain("aria-busy");
    expect(loading).toContain("OpsDashboardSkeleton");
    expect(loading).not.toContain("Loading...");
    expect(pageShell).toContain("ShellPageChrome");
    expect(pageShell).toContain("SectionHeader");
    expect(pageShell).not.toContain("DashboardShell");
  });

  it("dashboard reuses Academics metric/quick-action patterns", () => {
    expect(dashboard).toContain("MetricCard");
    expect(dashboard).toContain("DashboardMetricBars");
    expect(dashboard).toContain("QuickAction");
    expect(dashboard).toContain("SectionHeader");
    expect(dashboard).toContain("Manage Users");
    expect(dashboard).toContain("View Audit");
  });

  it("action icons follow Academics row-action sizing", () => {
    expect(actions).toContain('size="row"');
    expect(actions).toContain("aria-label");
    expect(actions).toContain("inline-flex flex-nowrap");
    expect(actions).toContain('from "lucide-react"');
  });

  it("does not introduce migrations or change Academics layout ownership", () => {
    expect(layout).not.toContain("create table");
    expect(pageShell).not.toContain("create table");
    expect(academicsLayout).toContain("Persistent Academics Admin chrome");
  });
});
