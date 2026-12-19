import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const audit = read("src/server/audit/write-audit.ts");
const auth = read("src/server/auth/actions.ts");
const privileged = read("src/server/db/service-role-client.ts");
const liveHelper = read("tests/helpers/live-supabase.ts");

describe("auth audit reliability", () => {
  it("does not race a short timeout that can abort an in-flight audit insert", () => {
    expect(audit).not.toContain("Promise.race");
    expect(audit).not.toContain("AUDIT_TIMEOUT");
    expect(audit).not.toMatch(/setTimeout\(\s*\(\)\s*=>\s*resolve\(\s*\{\s*error/);
  });

  it("records login and logout through the session RPC, not a privileged REST insert", () => {
    expect(auth).toContain('import { after } from "next/server"');
    expect(auth).toContain("after(run)");
    expect(auth).toContain('await recordAuthAuditEvent(supabase, "AUTH_LOGIN")');
    expect(auth).toContain("scheduleLoginAudit(supabase)");
    expect(auth).toContain('await recordAuthAuditEvent(supabase, "AUTH_LOGOUT")');
    expect(auth).toContain('await supabase.auth.signOut({ scope: "local" })');
    expect(auth).toContain('await supabase.auth.signOut({ scope: "global" })');
    expect(audit).toContain('rpc("record_auth_audit"');
    expect(audit).toContain("AUTH_LOGIN");
    expect(audit).toContain("AUTH_LOGOUT");
  });

  it("never lets audit failure fail login or logout", () => {
    expect(audit).toContain("Failed to write auth audit log");
    expect(audit).not.toContain("throw new AppError");
    const logout = auth.slice(
      auth.indexOf("export async function logoutAction"),
      auth.indexOf("export async function signOutAllDevicesAction"),
    );
    // Audit/require-user failures are swallowed; signOut still runs after the catch
    // (defaults to local via scope variable — not nested inside the catch body).
    expect(logout).toMatch(
      /try \{[\s\S]*recordAuthAuditEvent\(supabase, "AUTH_LOGOUT"\)[\s\S]*\} catch \{/,
    );
    expect(logout).toMatch(/\} catch \{[\s\S]*\}\s*[\s\S]*await supabase\.auth\.signOut\(\{ scope \}\)/);
    expect(logout).toContain('options?.scope === "global" ? "global" : "local"');
    expect(auth).toContain("scheduleLoginAudit(supabase)");
    expect(auth).not.toContain('void recordAuthAuditEvent(supabase, "AUTH_LOGIN")');
  });

  it("keeps the privileged Authorization header for secret-key REST calls", () => {
    expect(privileged).toContain('headers.set("Authorization", `Bearer ${secret}`)');
    expect(privileged).not.toContain('headers.delete("Authorization")');
    expect(liveHelper).not.toContain('headers.delete("Authorization")');
  });
});
