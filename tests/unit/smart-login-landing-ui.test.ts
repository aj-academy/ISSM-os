import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("smart login landing UI cleanup", () => {
  const page = read("src/app/page.tsx");
  const css = read("src/app/globals.css");

  it("signed-out landing keeps logo, title, and Sign in without module cards", () => {
    expect(page).toContain('href="/login"');
    expect(page).toContain(">Sign in<");
    expect(page).toContain("ISSM College OS");
    expect(page).toContain("issm-login--public");
    expect(page).toContain("issm-login-hero");
    expect(page).not.toContain(
      "Sign in with your college email. Your workspace opens from your authorized roles — no role selection required.",
    );
    // Module cards remain only for authenticated chooser path.
    expect(page).toContain("Choose an authorized module to continue.");
    expect(page).toContain("MODULE_DASHBOARD");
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
