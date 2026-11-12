import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

describe("loginAction defers AUTH_LOGIN audit off the redirect critical path", () => {
  it("uses next/server after() around recordAuthAuditEvent", () => {
    const source = fs.readFileSync(
      path.join(ROOT, "src/server/auth/actions.ts"),
      "utf8",
    );
    expect(source).toContain('from "next/server"');
    expect(source).toContain("after(async () => {");
    expect(source).toContain('recordAuthAuditEvent(supabase, "AUTH_LOGIN")');
    const redirectIdx = source.indexOf("redirect(decision.path)");
    const afterIdx = source.indexOf("after(async () => {");
    expect(afterIdx).toBeGreaterThan(-1);
    expect(redirectIdx).toBeGreaterThan(afterIdx);
  });
});
