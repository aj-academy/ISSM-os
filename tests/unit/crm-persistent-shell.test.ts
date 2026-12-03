import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function walkPages(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walkPages(full, out);
    else if (name === "page.tsx") out.push(full);
  }
  return out;
}

describe("CRM-grade persistent shell layouts", () => {
  const trees = [
    "src/app/(protected)/faculty",
    "src/app/(protected)/coordinator",
    "src/app/(protected)/student",
    "src/app/(protected)/admissions",
    "src/app/(protected)/placements",
    "src/app/(protected)/super-admin",
  ];

  it("module/role layouts own DashboardShell", () => {
    expect(read("src/app/(protected)/academics/admin/layout.tsx")).toContain("DashboardShell");
    expect(read("src/app/(protected)/faculty/layout.tsx")).toContain("DashboardShell");
    expect(read("src/app/(protected)/coordinator/layout.tsx")).toContain("DashboardShell");
    expect(read("src/app/(protected)/student/layout.tsx")).toContain("DashboardShell");
    // Admissions owns a dedicated persistent frame (sidebar + print/letter exclusions).
    expect(read("src/app/(protected)/admissions/layout.tsx")).toContain("AdmissionsAppFrame");
    expect(read("src/app/(protected)/placements/layout.tsx")).toContain("DashboardShell");
    expect(read("src/app/(protected)/super-admin/layout.tsx")).toContain("DashboardShell");
  });

  it("child pages do not remount DashboardShell", () => {
    for (const tree of trees) {
      for (const file of walkPages(path.resolve(process.cwd(), tree))) {
        const src = readFileSync(file, "utf8");
        expect(src, path.relative(process.cwd(), file)).not.toContain("DashboardShell");
      }
    }
  });

  it("Academics roles share academic-admin chrome selection", () => {
    const shell = read("src/components/layout/dashboard-shell.tsx");
    expect(shell).toContain('roleLabel === "Faculty Coordinator"');
    expect(shell).toContain('roleLabel === "Faculty"');
    expect(shell).toContain('roleLabel === "Student"');
    expect(shell).toContain('chrome={opsChrome ? "academic-admin" : "default"}');
  });

  it("shell supports optional per-page chrome overrides without remount", () => {
    const appShell = read("src/components/layout/issm-app-shell.tsx");
    const chrome = read("src/components/layout/shell-page-chrome.tsx");
    expect(appShell).toContain("ShellPageChromeProvider");
    expect(chrome).toContain("export function ShellPageChrome");
    expect(chrome).toContain("setChrome");
  });

  it("no hard internal navigation via window.location.assign/href assignment", () => {
    // Intentional Clear-all hard navigates (App Router soft replace can stall behind
    // streaming/RSC remount and leave filters stuck) and unified logout / session
    // invalidation hard navigates (clear Next.js Router Cache and prevent stale
    // protected state on browser back). Keep this allowlist tiny.
    const allowedHardNavigate = new Set([
      "src/components/admissions/command-center-filters-panel.tsx",
      "src/components/admissions/leads-workspace.tsx",
      "src/components/layout/sign-out-button.tsx",
      "src/components/auth/auth-identity-guard.tsx",
      "src/components/auth/session-inactivity-guard.tsx",
    ]);
    const srcRoot = path.resolve("src");
    const offenders: string[] = [];
    function walk(dir: string) {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) {
          if (name === "node_modules" || name === ".next") continue;
          walk(full);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(name)) continue;
        const rel = path.relative(process.cwd(), full).replaceAll("\\", "/");
        if (allowedHardNavigate.has(rel)) continue;
        const src = readFileSync(full, "utf8");
        if (/window\.location\.(href\s*=|assign\(|replace\()/.test(src)) {
          offenders.push(rel);
        }
      }
    }
    walk(srcRoot);
    expect(offenders).toEqual([]);
  });
});
