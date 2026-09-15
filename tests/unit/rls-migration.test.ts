import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20260912100000_phase02_foundation.sql",
  ),
  "utf8",
);

describe("AUTH-F07 to AUTH-F09 RLS migration guarantees", () => {
  it("enables RLS on every Phase 2 table", () => {
    for (const table of [
      "institutions",
      "users",
      "roles",
      "user_roles",
      "user_role_scopes",
      "app_settings",
      "audit_logs",
    ]) {
      expect(migration).toContain(`alter table public.${table} enable row level security`);
      expect(migration).toContain(`alter table public.${table} force row level security`);
    }
  });

  it("AUTH-F07: users select is self or super admin, not all authenticated rows", () => {
    expect(migration).toContain("users_select_self_or_super_admin");
    expect(migration).toContain("id = auth.uid()");
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.users[\s\S]*using\s*\(\s*true\s*\)/i,
    );
  });

  it("AUTH-F08 / AUTH-F09: no authenticated write policies on roles or audit", () => {
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.user_roles[\s\S]*for (insert|update|delete)/i,
    );
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.audit_logs[\s\S]*for (insert|update|delete)/i,
    );
    expect(migration).toContain("revoke all on table public.audit_logs");
    expect(migration).toContain("grant select on table public.audit_logs to authenticated");
  });

  it("does not assign roles in the auth signup trigger", () => {
    expect(migration).toContain("handle_new_auth_user");
    expect(migration).not.toMatch(
      /handle_new_auth_user[\s\S]*insert into public\.user_roles/i,
    );
  });
});
