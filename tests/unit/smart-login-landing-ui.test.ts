import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("smart login landing UI cleanup", () => {
  const page = read("src/app/page.tsx");
  const css = read("src/app/globals.css");

  it("root route redirects and never renders the retired module cards", () => {
    expect(page).toContain('redirect("/login")');
    expect(page).toContain("resolvePostLoginLanding");
    expect(page).not.toContain("Choose an authorized module to continue.");
    expect(page).not.toContain("MODULE_DASHBOARD");
    expect(page).not.toContain("Academic Operations");
    expect(page).not.toContain("Enter Academics");
    expect(page).not.toContain("issm-login--public");
  });

  it("does not force body overflow hidden for login viewport control", () => {
    const loginBlock = css.slice(css.indexOf(".issm-login {"), css.indexOf(".issm-login-card {"));
    expect(loginBlock).not.toMatch(/overflow:\s*hidden\s*;/);
    expect(loginBlock).toContain("overflow-y: auto");
    expect(css).toContain("min-height: 100dvh");
    expect(css).toContain(".issm-login-hero");
  });

  it("preserves bounded table scroll rules from PR #311", () => {
    expect(css).toContain(".issm-table-wrap");
    expect(css).toContain("max-height: min(70vh, calc(100dvh - 12rem))");
  });
});
