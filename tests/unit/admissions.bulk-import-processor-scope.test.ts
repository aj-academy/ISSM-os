import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const MIGRATION =
  "supabase/migrations/20261211180000_admissions_bulk_import_processor_scope.sql";

describe("bulk import processor scope correction", () => {
  const migration = read(MIGRATION);
  const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
  const sourceFilter = read("src/lib/admissions/lead-source-list-filter.ts");
  const capabilityMigration = read(
    "supabase/migrations/20261211170000_admissions_bulk_lead_import_capability.sql",
  );

  it("replaces chunk RPC without touching the installed capability migration", () => {
    expect(migration).toContain(
      "create or replace function public.admissions_bulk_import_process_valid_chunk",
    );
    expect(migration).toContain("grant execute on function public.admissions_bulk_import_process_valid_chunk");
    expect(migration).toContain("to service_role");
    expect(migration).toMatch(
      /revoke all on function public\.admissions_bulk_import_process_valid_chunk[\s\S]*authenticated/,
    );
    expect(capabilityMigration).not.toContain("v_batch_scope");
  });

  it("requires parent batch scope and rejects mismatched row scopes", () => {
    expect(migration).toContain("v_batch_scope := v_batch.scope_id");
    expect(migration).toContain(
      "ADMISSIONS_VALIDATION: import batch is missing operational scope",
    );
    expect(migration).toContain("ROW_SCOPE_MISMATCH");
    expect(migration).toContain("t.row_scope_id is distinct from v_batch_scope");
    expect(migration).not.toContain("current_app_user_default_scope_id()");
  });

  it("stamps TEST/REAL batch scope and catalogue primary_source_id onto new leads", () => {
    expect(migration).toContain("primary_source_id");
    expect(migration).toContain("t.source_id");
    expect(migration).toContain("v_batch_scope");
    expect(migration).toMatch(
      /insert into public\.admission_leads \([\s\S]*primary_source_id[\s\S]*scope_id[\s\S]*v_batch_scope/,
    );
  });

  it("scopes duplicate matching and intake receipts to the batch operational scope", () => {
    expect(migration).toContain("l.scope_id is not distinct from v_batch_scope");
    expect(migration).toMatch(
      /insert into public\.admission_integration_intake_events \([\s\S]*scope_id[\s\S]*v_batch_scope/,
    );
    expect(migration).toContain("FIXED_STAFF");
    expect(migration).toContain("v_verified_fixed_assignee");
  });

  it("fallback processor stamps batch.scope_id without inventing a REAL default", () => {
    expect(chunks).toContain("if (batch.scope_id) leadPatch.scope_id = batch.scope_id");
    expect(chunks).toContain('leadUpdate.is("scope_id", null)');
    expect(chunks).toContain("never invent a REAL default");
    expect(migration).toContain("Do not invent a default REAL scope");
  });

  it("keeps legacy source filter fallback for MANUAL_IMPORT when primary_source_id resolves", () => {
    expect(sourceFilter).toContain("primary_source_id");
    expect(sourceFilter).toContain("primary_source_id.is.null");
    expect(sourceFilter).toContain("source.in.");
    expect(migration).toContain("admission_lead_sources");
    expect(migration).toContain("lower(btrim(s.code)) = lower(btrim(t.source))");
  });
});
