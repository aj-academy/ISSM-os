import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions login scroll", () => {
  it("scrolls the login shell instead of clipping a centered card", () => {
    const css = read("src/app/globals.css");
    const login = css.slice(css.indexOf(".issm-login {"), css.indexOf(".issm-login-card {"));
    expect(login).toContain("overflow-y: auto");
    expect(login).toContain("height: 100dvh");
    expect(login).not.toContain("place-items: center");
    const card = css.slice(css.indexOf(".issm-login-card {"), css.indexOf(".issm-field {"));
    expect(card).toContain("margin-block: auto");
    expect(card).toContain("flex: 0 0 auto");
  });

  it("keeps the admissions login form reachable without a hidden scrollbar", () => {
    const page = read("src/components/auth/module-login-page.tsx");
    expect(page).toContain('className="issm-login"');
    expect(page).not.toContain("scrollbar-hidden");
    const form = read("src/components/auth/login-form.tsx");
    expect(form).toContain('type="submit"');
    expect(form).toContain("Official email");
    expect(form).not.toContain("requestedRole");
    expect(form).toContain("Show");
  });
});
