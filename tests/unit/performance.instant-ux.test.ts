import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

function walkLoading(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkLoading(full, out);
    else if (name === "loading.tsx") out.push(full);
  }
  return out;
}

describe("Instant UX loading boundaries", () => {
  it("keeps Academics Admin shell in the layout so route loaders do not blank the chrome", () => {
    const layout = read("src/app/(protected)/academics/admin/layout.tsx");
    expect(layout).toContain("DashboardShell");
    expect(layout).toContain("guardRoleRoute");
    const students = read("src/app/(protected)/academics/admin/students/page.tsx");
    expect(students).not.toContain("DashboardShell");
    expect(students).toContain("PeopleWorkspace");
  });

  it("students loading uses a page-shaped skeleton instead of blank text", () => {
    const src = read("src/app/(protected)/academics/admin/students/loading.tsx");
    expect(src).toContain("OpsListPageSkeleton");
    expect(src).not.toContain("Loading students...");
  });

  it("faculty loading uses a page-shaped skeleton instead of blank text", () => {
    const src = read("src/app/(protected)/academics/admin/faculty/loading.tsx");
    expect(src).toContain("OpsListPageSkeleton");
    expect(src).not.toContain("Loading faculty...");
  });

  it("NotificationBell is streamed behind Suspense in DashboardShell", () => {
    // Contract: unread count must not block shell chrome. Client bell fetches
    // after paint (stronger than wrapping a sync child in Suspense).
    const shell = read("src/components/layout/dashboard-shell.tsx");
    const bell = read("src/components/notifications/notification-bell.tsx");
    expect(shell).toContain("NotificationBell");
    expect(shell).not.toMatch(/await[\s\S]{0,80}[Nn]otif/);
    expect(bell).toMatch(/["']use client["']/);
    expect(bell).toContain("useEffect");
    expect(bell).toContain("/api/academics/notifications/unread-count");
  });

  it("sidebar active state prefers pathname over layout sidebarCurrent", () => {
    const src = read("src/lib/navigation/resolve-active-key.ts");
    const nav = read("src/components/layout/issm-sidebar-nav.tsx");
    expect(src).toContain("Prefer the URL");
    expect(src).toContain("pathMatches.sort");
    expect(nav).toContain("resolveActiveKey");
  });

  it("operational loading.tsx files avoid blank text-only fallbacks", () => {
    const roots = [
      "src/app/(protected)/academics",
      "src/app/(protected)/admissions",
      "src/app/(protected)/placements",
      "src/app/(protected)/coordinator",
      "src/app/(protected)/faculty",
      "src/app/(protected)/student",
    ];
    const blank = [];
    for (const root of roots) {
      for (const file of walkLoading(path.resolve(process.cwd(), root))) {
        const src = readFileSync(file, "utf8");
        const onlyText =
          /Loading [A-Za-z].*\.\.\./.test(src) &&
          !src.includes("Skeleton") &&
          !src.includes("DashboardLoading") &&
          !src.includes("animate-pulse") &&
          !src.includes("aria-busy");
        if (onlyText) blank.push(path.relative(process.cwd(), file));
      }
    }
    expect(blank).toEqual([]);
  });

  it("pins Vercel functions near Supabase Tokyo when configured", () => {
    const vercel = read("vercel.json");
    expect(vercel).toContain('"hnd1"');
  });
});
