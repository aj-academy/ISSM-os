import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isProtectedModulePath, safeReturnPath } from "@/lib/modules/paths";
import { workspaceForModuleRole } from "@/lib/auth/login-roles";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("student dual-module switcher and chooser surface", () => {
  it("renders ModuleSwitcher inside academicAdminChrome for both desktop and mobile headers", () => {
    const shell = read("src/components/layout/issm-app-shell.tsx");
    const mobileStart = shell.indexOf('<header className="issm-mobile-topbar">');
    const mobileEnd = shell.indexOf("</header>", mobileStart);
    expect(mobileStart).toBeGreaterThan(-1);
    expect(mobileEnd).toBeGreaterThan(mobileStart);
    const mobileHeader = shell.slice(mobileStart, mobileEnd);
    expect(mobileHeader).toContain("<ModuleSwitcher");

    const desktopStripStart = shell.indexOf("hasModuleSwitcher");
    expect(desktopStripStart).toBeGreaterThan(-1);
    expect(shell).toContain('data-testid="module-switcher-bar"');
    expect(shell).toContain('data-testid="campus-indicator"');
    expect(shell.match(/<ModuleSwitcher/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
  });

  it("maps student module switcher links strictly to student workspaces", () => {
    expect(workspaceForModuleRole("ACADEMICS", "STUDENT")).toBe("/academics/student");
    expect(workspaceForModuleRole("PLACEMENTS", "STUDENT")).toBe("/placements/my-drives");

    const switcher = read("src/components/layout/module-switcher.tsx");
    expect(switcher).toContain("modules.filter((moduleCode) => moduleCode !== current)");
    expect(switcher).toContain('workspaceForModuleRole(moduleCode, "STUDENT")');
    expect(switcher).toContain("MODULE_SELECT_PATH");
    expect(switcher).toContain("All modules");
  });

  it("protects /modules/select and redirects single-module users fail-closed on the server", () => {
    expect(isProtectedModulePath("/modules/select")).toBe(true);
    expect(safeReturnPath("/modules/select")).toBe("");

    const selectPage = read("src/app/(protected)/modules/select/page.tsx");
    expect(selectPage).toContain("requireActiveUser");
    expect(selectPage).toContain("resolveUserLandingDestinations");
    expect(selectPage).toContain("if (destinations.length === 1)");
    expect(selectPage).toContain("redirect(destinations[0]!.path)");
    expect(selectPage).not.toContain('"ADMISSIONS"');
  });
});
