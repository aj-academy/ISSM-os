import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.join(process.cwd(), rel), "utf8");
}

describe("application-wide table overflow containment", () => {
  it("shell main tracks shrink with minmax(0, 1fr) and clip page-level X overflow", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/\.issm-shell\s*\{[\s\S]*?grid-template-columns:\s*258px minmax\(0,\s*1fr\)/);
    expect(css).toMatch(/\.issm-shell\s*\{[\s\S]*?overflow:\s*hidden/);
    expect(css).toMatch(/\.issm-shell\s*\{[\s\S]*?grid-template-rows:\s*minmax\(0,\s*1fr\)/);
    expect(css).toMatch(/@supports \(height:\s*100dvh\)[\s\S]*?\.issm-shell\s*\{[\s\S]*?height:\s*100dvh/);
    expect(css).toMatch(/html:has\(\.issm-shell\),\s*body:has\(\.issm-shell\)\s*\{[\s\S]*?overflow:\s*hidden/);
    expect(css).toMatch(/html:has\(\.issm-shell\),\s*body:has\(\.issm-shell\)\s*\{[\s\S]*?overflow:\s*clip/);
    expect(css).toMatch(/body:has\(\.issm-shell\)\s*\{[\s\S]*?position:\s*fixed/);
    expect(css).toMatch(
      /\.issm-shell-academics\s*\{[\s\S]*?grid-template-columns:\s*222px minmax\(0,\s*1fr\)/,
    );
    expect(css).toMatch(
      /\.issm-shell-academics\[data-sidebar-collapsed="true"\]\s*\{[\s\S]*?72px minmax\(0,\s*1fr\)/,
    );
    expect(css).toMatch(
      /\.issm-shell-placements\s*\{[\s\S]*?grid-template-columns:\s*222px minmax\(0,\s*1fr\)/,
    );
    expect(css).toMatch(
      /\.issm-shell-placements\[data-sidebar-collapsed="true"\]\s*\{[\s\S]*?72px minmax\(0,\s*1fr\)/,
    );
    expect(css).toMatch(/\.issm-shell-admissions\s*\{[\s\S]*?minmax\(0,\s*1fr\)/);
  });

  it("content and shared table wraps refuse to expand ancestors", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/\.issm-content\s*\{[\s\S]*?min-width:\s*0/);
    expect(css).toMatch(/\.issm-main\s*\{[\s\S]*?min-width:\s*0/);
    expect(css).toMatch(/\.issm-main\s*\{[\s\S]*?overflow:\s*hidden/);
    expect(css).toMatch(/\.issm-table-wrap\s*\{[\s\S]*?min-width:\s*0/);
    expect(css).toMatch(/\.academic-table-wrap\s*\{[\s\S]*?min-width:\s*0/);
    expect(css).toMatch(/\.issm-datatable\s*\{[\s\S]*?min-width:\s*0/);
    expect(css).toMatch(/\.issm-datatable__scroll\s*\{[\s\S]*?min-width:\s*0/);
  });

  it("keeps table-local horizontal scroll ownership (not body-only concealment)", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/\.issm-datatable__scroll\s*\{[\s\S]*?overflow:\s*auto/);
    expect(css).toMatch(/\.issm-table-wrap\s*\{[\s\S]*?overflow:\s*auto/);
    expect(css).toMatch(/\.issm-table-scroll\s*\{[\s\S]*?overflow-x:\s*auto/);
    // Do not globally hide body overflow as the sole fix.
    expect(css).not.toMatch(/^html\s*\{\s*overflow-x:\s*hidden/m);
    expect(css).not.toMatch(/^body\s*\{\s*overflow-x:\s*hidden/m);
  });

  it("keeps optional nested table-workspace H+V mode available without forcing Users into it", () => {
    const css = read("src/app/globals.css");
    const gsaShell = read("src/components/layout/global-super-admin-page-shell.tsx");
    expect(gsaShell).toContain("issm-page-stack");
    expect(css).toContain(".issm-table-workspace");
    expect(css).toContain(".issm-page-stack");
    expect(css).toMatch(/html:has\(\.issm-shell\),\s*body:has\(\.issm-shell\)/);
    expect(css).toMatch(/overflow:\s*hidden/);
    expect(css).toMatch(
      /\.issm-content:has\(\.issm-table-workspace\)\s*\{[\s\S]*?overflow:\s*hidden/,
    );
    expect(css).toMatch(
      /\.issm-content:has\(\.issm-table-workspace\) > \.issm-page-stack/,
    );
    expect(css).toMatch(/\.issm-page-stack > \.issm-table-workspace/);
    expect(css).toMatch(
      /\.issm-table-workspace \.issm-datatable__scroll\s*\{[\s\S]*?flex:\s*1 1 0%/,
    );
    expect(css).toMatch(
      /\.issm-table-workspace \.issm-datatable__scroll\s*\{[\s\S]*?overflow:\s*auto/,
    );
  });

  it("Users / Access uses content-owned vertical scroll like Admissions Data", () => {
    const css = read("src/app/globals.css");
    const workspace = read("src/components/super-admin/users-workspace.tsx");
    const table = read("src/components/datatable/issm-data-table.tsx");
    expect(workspace).toContain('className="issm-users-directory"');
    expect(workspace).not.toContain("issm-table-workspace");
    expect(css).toContain(".issm-users-directory");
    expect(css).toMatch(
      /\.issm-users-directory \.issm-datatable__scroll\s*\{[\s\S]*?max-height:\s*none/,
    );
    const usersScrollRule = css.match(
      /\.issm-users-directory \.issm-datatable__scroll\s*\{[^}]*\}/,
    )?.[0];
    expect(usersScrollRule).toBeTruthy();
    const usersScrollDecls = usersScrollRule!.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(usersScrollDecls).toMatch(/overflow-x:\s*auto/);
    // Must not pair overflow-x:auto with overflow-y:visible (computes to auto and traps wheel).
    expect(usersScrollDecls).toMatch(/overflow-y:\s*clip/);
    expect(usersScrollDecls).not.toMatch(/overflow-y:\s*visible/);
    expect(table).toContain('closest(".issm-users-directory")');
    expect(table).toContain("content.scrollTop = 0");
    expect(table).toContain('addEventListener("wheel"');
  });
});
