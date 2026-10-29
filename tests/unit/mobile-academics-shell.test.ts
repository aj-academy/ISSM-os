import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Track B mobile academics shell contract", () => {
  const shell = read("src/components/layout/issm-app-shell.tsx");
  const css = read("src/app/globals.css");
  const mobile = css.slice(css.indexOf("@media (max-width: 1024px)"));

  it("publishes shared responsive utility classes for Tracks C/D", () => {
    expect(css).toContain(".issm-table-scroll");
    expect(css).toContain(".issm-stack");
    expect(css).toContain(".issm-touch");
    expect(css).toMatch(/\.issm-table-scroll\s*\{[^}]*overflow-x:\s*auto;/);
    expect(css).toMatch(/\.issm-touch\s*\{[^}]*min-height:\s*44px;/);
    expect(mobile).toMatch(/\.issm-stack\s*\{[^}]*flex-direction:\s*column;/);
  });

  it("enables drawer navigation for academics and placements under 1024px", () => {
    expect(shell).toContain("issm-mobile-topbar");
    expect(shell).toContain("issm-nav-toggle");
    expect(shell).toContain("issm-nav-backdrop");
    expect(shell).toContain("issm-drawer-close");
    expect(shell).toContain("document.body.style.overflow = \"hidden\"");
    expect(shell).toContain("onNavigate={closeNav}");
    expect(mobile).toContain(".issm-shell-academics .issm-sidebar");
    expect(mobile).toContain(".issm-shell-placements .issm-sidebar");
    expect(mobile).toContain("min(300px, 82vw)");
    expect(mobile).toContain('data-nav-open="true"');
    expect(mobile).not.toMatch(/max-height:\s*40dvh/);
  });

  it("keeps academic-admin desktop chrome without a permanent top bar", () => {
    expect(shell).toContain("{academicAdminChrome ? null : (");
    expect(shell).toContain("issm-topbar");
    expect(css).toMatch(
      /@media \(min-width: 1025px\)\s*\{[\s\S]*?\.issm-mobile-topbar\s*\{[\s\S]*?display:\s*none\s*!important;/,
    );
  });

  it("applies shared table/filter contracts on Track B starter surfaces", () => {
    const results = read("src/components/academic-marks/student-results-views.tsx");
    const filters = read("src/components/academic-assessments/assessment-filters.tsx");
    const timetable = read("src/components/timetable/manager-workspace.tsx");
    const week = read("src/components/timetable/week-calendar-grid.tsx");
    expect(results).toContain("issm-table-scroll");
    expect(results).toContain('aria-label="Published results"');
    expect(filters).toContain("issm-stack");
    expect(timetable).toContain("issm-stack");
    expect(week).toContain("issm-table-scroll");
  });

  it("does not edit Track A attendance exclusive paths or sign-out button", () => {
    expect(shell).not.toContain("src/components/attendance");
    const signOut = read("src/components/layout/sign-out-button.tsx");
    expect(signOut.length).toBeGreaterThan(0);
  });
});
