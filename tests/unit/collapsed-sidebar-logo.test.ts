import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.join(process.cwd(), rel), "utf8");
}

describe("collapsed sidebar institution logo", () => {
  const css = read("src/app/globals.css");
  const logo = read("src/components/shared/issm-logo.tsx");
  const shell = read("src/components/layout/issm-app-shell.tsx");

  it("uses the shared institutional lockup asset (no generic substitute icon)", () => {
    expect(logo).toContain("ISSM_LOGO_PUBLIC_PATH");
    expect(logo).toContain("ISSM_INSTITUTION_DISPLAY_NAME");
    expect(logo).toContain("object-contain");
    expect(shell).toContain("IssmLogo");
    expect(shell).toContain("issm-brand-logo-frame");
    expect(shell).toContain('data-issm-brand="institution"');
  });

  it("scales the official lockup proportionally in every collapsible shell", () => {
    for (const shellName of ["admissions", "academics", "placements"] as const) {
      expect(css).toMatch(
        new RegExp(
          `\\.issm-shell-${shellName}\\[data-sidebar-collapsed="true"\\] \\.issm-brand-logo-frame`,
        ),
      );
    }
    expect(css).toMatch(
      /\.issm-shell-admissions\[data-sidebar-collapsed="true"\] \.issm-brand-logo-frame,[\s\S]*?width:\s*52px/,
    );
    expect(css).toMatch(
      /\[data-sidebar-collapsed="true"\][\s\S]*?\.issm-brand-logo[\s\S]*?width:\s*52px !important/,
    );
    expect(css).toMatch(
      /\[data-sidebar-collapsed="true"\][\s\S]*?\.issm-brand-logo[\s\S]*?object-fit:\s*contain/,
    );
    expect(css).toMatch(
      /\[data-sidebar-collapsed="true"\][\s\S]*?\.issm-brand-logo[\s\S]*?object-position:\s*center/,
    );
    // Collapsed frame must not keep the old left-crop window.
    expect(css).toMatch(
      /\[data-sidebar-collapsed="true"\] \.issm-brand-logo-frame,[\s\S]*?overflow:\s*visible/,
    );
  });

  it("centers the brand block in the collapsed rail with gap below the logo", () => {
    expect(css).toMatch(
      /\.issm-shell-admissions\[data-sidebar-collapsed="true"\] \.issm-brand-admissions,[\s\S]*?justify-content:\s*center/,
    );
    expect(css).toMatch(
      /\.issm-shell-academics\[data-sidebar-collapsed="true"\] \.issm-brand,[\s\S]*?\.issm-shell-placements\[data-sidebar-collapsed="true"\] \.issm-brand\s*\{[\s\S]*?padding:\s*10px 4px 14px/,
    );
  });

  it("restores the full lockup when the mobile drawer is open", () => {
    expect(css).toMatch(
      /\.issm-shell-admissions\[data-nav-open="true"\]\[data-sidebar-collapsed="true"\] \.issm-brand-logo-frame/,
    );
    expect(css).toMatch(
      /\.issm-shell-academics\[data-nav-open="true"\]\[data-sidebar-collapsed="true"\] \.issm-brand-logo-frame/,
    );
    expect(css).toMatch(
      /\.issm-shell-placements\[data-nav-open="true"\]\[data-sidebar-collapsed="true"\] \.issm-brand-logo-frame/,
    );
    expect(css).toMatch(
      /\[data-nav-open="true"\]\[data-sidebar-collapsed="true"\] \.issm-brand-logo-frame[\s\S]*?max-width:\s*100%/,
    );
  });

  it("preserves table overflow containment alongside the logo fix", () => {
    expect(css).toMatch(/\.issm-shell\s*\{[\s\S]*?overflow:\s*hidden/);
    expect(css).toMatch(/html:has\(\.issm-shell\),\s*body:has\(\.issm-shell\)/);
    expect(css).toMatch(/\.issm-datatable__scroll\s*\{[\s\S]*?min-width:\s*0/);
    expect(css).toMatch(
      /\.issm-shell-academics\[data-sidebar-collapsed="true"\]\s*\{[\s\S]*?72px minmax\(0,\s*1fr\)/,
    );
  });
});
