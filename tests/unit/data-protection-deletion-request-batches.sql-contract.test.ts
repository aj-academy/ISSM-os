import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261017120000_data_protection_deletion_request_batches.sql",
);

describe("deletion request batches SQL security contract", () => {
  it("forces RLS and denies direct table grants on batches", () => {
    expect(migration).toContain(
      "alter table public.data_protection_deletion_request_batches enable row level security",
    );
    expect(migration).toContain(
      "alter table public.data_protection_deletion_request_batches force row level security",
    );
    expect(migration).toContain(
      "revoke all on table public.data_protection_deletion_request_batches",
    );
    expect(migration).toContain("from public, anon, authenticated");
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.data_protection_deletion_request_batches/i,
    );
  });

  it("adds nullable batch_id without rewriting archive migrations", () => {
    expect(migration).toContain("add column if not exists batch_id uuid");
    expect(migration).not.toContain("20261016120000");
    expect(migration).not.toContain("archive_admission_lead");
    expect(migration).not.toContain("restore_admission_deleted_lead");
  });

  it("sets search_path and security definer on batch entry points", () => {
    for (const name of [
      "list_admissions_deleted_lead_date_groups",
      "list_admissions_deleted_leads_for_date_group",
      "create_data_protection_deletion_request_batch",
      "list_data_protection_deletion_request_batches",
      "get_data_protection_deletion_request_batch",
      "decide_data_protection_deletion_request_batch",
    ]) {
      expect(migration).toContain(`create or replace function public.${name}`);
      expect(migration).toMatch(
        new RegExp(
          `create or replace function public\\.${name}[\\s\\S]*?security definer[\\s\\S]*?set search_path = public`,
          "i",
        ),
      );
      expect(migration).toContain(`grant execute on function public.${name}`);
    }
  });

  it("scopes staff date groups to institution and soft-deleted leads", () => {
    expect(migration).toContain("a.institution_id = v_inst");
    expect(migration).toContain("l.deleted_at is not null");
    expect(migration).toContain("data_protection_institution_timezone");
    expect(migration).toContain("Asia/Kolkata");
  });

  it("enforces duplicate pending and batch confirmation for approve", () => {
    expect(migration).toContain("DUPLICATE_PENDING");
    expect(migration).toContain("CONFIRMATION_MISMATCH");
    expect(migration).toContain("ISSM-DRB-");
    expect(migration).toContain("cardinality(v_ids) > 50");
  });

  it("keeps per-item audit and governance-only approve", () => {
    expect(migration).toContain("DELETION_REQUEST_CREATED");
    expect(migration).toContain("DELETION_REQUEST_BATCH_CREATED");
    expect(migration).toContain("DELETION_REQUEST_BATCH_DECIDED");
    expect(migration).toContain("purgeAuthorized', false");
    expect(migration).toContain("DATA_PROTECTION_INVARIANT: approval must not mutate lead rows");
  });
});
