import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static SQL / RLS contract checks for Phase 2.
 * Live Postgres RLS and concurrency assertions require an isolated DB and are
 * reported separately when that environment is available.
 */
function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261015180000_data_protection_deletion_requests.sql",
);

describe("deletion requests SQL security contract", () => {
  it("forces RLS and denies direct table grants", () => {
    expect(migration).toContain(
      "alter table public.data_protection_deletion_requests enable row level security",
    );
    expect(migration).toContain(
      "alter table public.data_protection_deletion_requests force row level security",
    );
    expect(migration).toContain(
      "revoke all on table public.data_protection_deletion_requests",
    );
    expect(migration).toContain("from public, anon, authenticated");
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.data_protection_deletion_requests/i,
    );
  });

  it("sets search_path and uses security definer on entry points", () => {
    for (const name of [
      "create_data_protection_deletion_request",
      "list_data_protection_deletion_requests",
      "preview_data_protection_deletion_request",
      "approve_data_protection_deletion_request",
      "reject_data_protection_deletion_request",
      "cancel_data_protection_deletion_request",
      "list_admissions_deleted_leads_for_deletion_request",
    ]) {
      expect(migration).toContain(`create or replace function public.${name}`);
      expect(migration).toMatch(
        new RegExp(
          `create or replace function public\\.${name}[\\s\\S]*?security definer[\\s\\S]*?set search_path = public`,
          "i",
        ),
      );
    }
  });

  it("locks concurrent decisions and blocks invalid transitions", () => {
    expect(migration).toContain("pg_advisory_xact_lock");
    expect(migration).toContain("for update");
    expect(migration).toContain("INVALID_STATE");
    expect(migration).toContain("SELF_APPROVAL_DENIED");
    expect(migration).toContain("SELF_DECISION_DENIED");
    expect(migration).toContain("requester_user_id = auth.uid()");
  });

  it("scopes staff listing to current institution and soft-deleted leads", () => {
    expect(migration).toContain("list_admissions_deleted_leads_for_deletion_request");
    expect(migration).toContain("a.institution_id = v_inst");
    expect(migration).toContain("l.deleted_at is not null");
    expect(migration).toContain("current_app_user_institution_id()");
  });
});
