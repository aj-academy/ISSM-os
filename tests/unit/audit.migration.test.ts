import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const phase8c1 = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260915180000_phase08c1_auth_audit.sql"),
  "utf8",
);
const foundation = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912100000_phase02_foundation.sql"),
  "utf8",
);

describe("Phase 8C.1 auth audit migration", () => {
  it("is a new file and does not rewrite Phase 2 audit RLS", () => {
    expect(phase8c1).toContain("record_auth_audit");
    expect(phase8c1).toContain("Does not modify Phase 2–8C migration files");
    expect(phase8c1).toContain("Does not weaken audit_logs RLS");
    expect(foundation).not.toContain("record_auth_audit");
    expect(foundation).toContain("revoke all on table public.audit_logs");
    expect(foundation).not.toMatch(
      /create policy[\s\S]*on public\.audit_logs[\s\S]*for insert/i,
    );
  });

  it("only allows AUTH_LOGIN and AUTH_LOGOUT for auth.uid()", () => {
    expect(phase8c1).toContain("AUTH_LOGIN");
    expect(phase8c1).toContain("AUTH_LOGOUT");
    expect(phase8c1).toContain("auth.uid()");
    expect(phase8c1).toContain("Unsupported audit action");
    expect(phase8c1).toContain("grant execute on function public.record_auth_audit(text) to authenticated");
    expect(phase8c1).toContain("revoke all on function public.record_auth_audit(text) from public, anon");
  });
});
