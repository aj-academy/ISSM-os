import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { workspaceForModuleRole } from "@/lib/auth/login-roles";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Student unified Academics|Placements module switch", () => {
  it("maps student workspaces without a second login path", () => {
    expect(workspaceForModuleRole("ACADEMICS", "STUDENT")).toBe("/academics/student");
    expect(workspaceForModuleRole("PLACEMENTS", "STUDENT")).toBe("/placements/my-drives");
  });

  it("ModuleSwitcher uses student workspaces when roleLabel is Student", () => {
    const source = read("src/components/layout/module-switcher.tsx");
    expect(source).toContain("workspaceForModuleRole");
    expect(source).toContain('roleLabel === "Student"');
    expect(source).toContain('workspaceForModuleRole(moduleCode, "STUDENT")');
  });

  it("shell shows ModuleSwitcher on mobile for Student and passes roleLabel", () => {
    const shell = read("src/components/layout/issm-app-shell.tsx");
    expect(shell).toContain('roleLabel === "Student"');
    expect(shell).toContain("roleLabel={roleLabel}");
    expect(shell).toContain("<ModuleSwitcher");
  });
});
