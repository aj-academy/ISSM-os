import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function read(rel: string) {
  return readFileSync(path.join(root, rel), "utf8");
}

describe("bounded table + sidebar scroll contracts", () => {
  it("bounds shared table wraps and allows opt-out", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/\.issm-table-wrap\s*\{[\s\S]*?max-height:\s*min\(70vh/);
    expect(css).toMatch(/\.academic-table-wrap\s*\{[\s\S]*?max-height:\s*min\(70vh/);
    expect(css).toContain(".issm-table-wrap--unbounded");
    expect(css).toMatch(/\.issm-table-wrap th[\s\S]*?position:\s*sticky/);
  });

  it("keeps PlacementTable vertically scrollable inside the wrap", () => {
    const src = read("src/components/placement/placement-table.tsx");
    expect(src).toContain("overflow-y-auto");
    expect(src).not.toContain("overflow-y-visible");
    expect(src).toContain('data-issm-table-scroll="placement"');
  });

  it("scrolls sidebar nav independently of the aside shell", () => {
    const css = read("src/app/globals.css");
    const academics = read("src/components/layout/academics-sidebar-scroll.tsx");
    const shell = read("src/components/layout/issm-app-shell.tsx");
    expect(css).toMatch(/\.issm-sidebar\s*\{[\s\S]*?overflow:\s*hidden;/);
    expect(css).toMatch(/\.issm-sidebar\s*>\s*\.min-h-0\s*\{[\s\S]*?overflow-y:\s*auto;/);
    expect(academics).toContain("overflow-y-auto");
    expect(shell).toContain('data-issm-sidebar-scroll="module"');
    expect(shell).not.toContain('admissionsShell\n                ? "min-h-0 flex-1 overflow-hidden"');
  });

  it("defaults AdmissionsDataTable to sticky bounded headers", () => {
    const src = read("src/components/admissions/ui/section-card.tsx");
    expect(src).toMatch(/stickyHeader\s*=\s*true/);
    expect(src).toContain("issm-adm-table-sticky");
    expect(src).toContain("overflow-y-auto");
  });
});
