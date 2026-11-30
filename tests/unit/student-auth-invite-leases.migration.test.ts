import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  process.cwd(),
  "supabase/migrations/20261126170000_student_auth_invite_leases.sql",
);
const sql = readFileSync(migrationPath, "utf8");

describe("student_auth_invite_leases migration security & concurrency contract", () => {
  it("creates an RLS+FORCE RLS table keyed by (institution_id, normalized_email)", () => {
    expect(sql).toContain("create table if not exists public.student_auth_invite_leases");
    expect(sql).toContain("primary key (institution_id, normalized_email)");
    expect(sql).toContain("status in ('IN_FLIGHT', 'SENT', 'FAILED', 'AMBIGUOUS')");
    expect(sql).toContain("reclaimed_from text check");
    expect(sql).toContain("previous_updated_at timestamptz");
    expect(sql).toContain("alter table public.student_auth_invite_leases enable row level security");
    expect(sql).toContain("alter table public.student_auth_invite_leases force row level security");
  });

  it("revokes direct table DML from ALL roles including service_role (RPC-only access)", () => {
    expect(sql).toContain(
      "revoke all on table public.student_auth_invite_leases from public, anon, authenticated, service_role",
    );
    expect(sql).not.toMatch(
      /grant\s+[^;]*on\s+table\s+public\.student_auth_invite_leases\s+to\s+service_role/i,
    );
    expect(sql).toContain(
      "revoke all on function public.claim_student_auth_invite_lease(uuid, text, integer) from public, anon, authenticated",
    );
    expect(sql).toContain(
      "grant execute on function public.claim_student_auth_invite_lease(uuid, text, integer) to service_role",
    );
    expect(sql).toContain(
      "revoke all on function public.finalize_student_auth_invite_lease(uuid, text, uuid, text, integer) from public, anon, authenticated",
    );
    expect(sql).toContain(
      "grant execute on function public.finalize_student_auth_invite_lease(uuid, text, uuid, text, integer) to service_role",
    );
  });

  it("uses SECURITY DEFINER with search_path = public, pg_catalog and lease_token fencing", () => {
    expect(sql).toMatch(/security definer\s+set search_path = public, pg_catalog/gi);
    expect(sql).toContain("on conflict (institution_id, normalized_email) do update");
    expect(sql).toContain("l.lease_token = p_lease_token");
    expect(sql).toContain("and l.status = 'IN_FLIGHT'");
    expect(sql).toContain("p_lease_ttl_seconds integer default 90");
  });

  it("does not alter auth schema, existing business tables, or existing REAL/TEST isolation policies", () => {
    expect(sql).not.toMatch(/alter\s+table\s+public\.(users|student_profiles|data_scopes|admissions)/i);
    expect(sql).not.toMatch(/\bauth\.(users|identities)\b/i);
  });
});
