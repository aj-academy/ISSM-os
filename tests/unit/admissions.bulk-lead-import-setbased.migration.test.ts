import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261201121000_admissions_bulk_lead_import_setbased.sql",
);
const p0Migration = read(
  "supabase/migrations/20261201122000_admissions_bulk_lead_import_p0_hardening.sql",
);
const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
const parseFile = read("src/server/services/imports/parse-file.ts");

describe("admissions bulk lead import set-based migration", () => {
  it("exposes bulk number allocator and chunk RPC with service_role-only grants", () => {
    expect(migration).toContain("admissions_allocate_lead_numbers");
    expect(migration).toContain("admission_lead_number_counters");
    expect(migration).toContain("ISSM-LEAD-");
    expect(migration).toContain("admissions_bulk_import_process_valid_chunk");
    expect(migration).toContain("grant execute on function public.admissions_allocate_lead_numbers");
    expect(migration).toContain("grant execute on function public.admissions_bulk_import_process_valid_chunk");
    expect(migration).toContain("to service_role");
    expect(migration).toMatch(
      /revoke all on function public\.admissions_bulk_import_process_valid_chunk[\s\S]*authenticated/,
    );
    expect(migration).toMatch(
      /grant execute on function public\.admissions_bulk_import_process_valid_chunk[\s\S]*service_role/,
    );
  });

  it("defaults assignment_strategy to UNASSIGNED on import batches", () => {
    expect(migration).toContain("alter column assignment_strategy set default 'UNASSIGNED'");
  });

  it("parses normalized_payload keys and returns chunk counters", () => {
    expect(migration).toContain("firstName");
    expect(migration).toContain("counsellorUserId");
    expect(migration).toContain("admissionProgramOfferingId");
    expect(migration).toContain("external_provider");
    expect(migration).toContain("'MANUAL_IMPORT'");
    expect(migration).toContain("format('import:%s:%s'");
    expect(migration).toContain("'processed'");
    expect(migration).toContain("'remaining'");
    expect(migration).toContain("LEAD_IMPORTED");
    expect(migration).toContain("admission_lead_source_attributions");
  });
});

describe("admissions bulk lead import P0 hardening migration", () => {
  it("sets external_lead_id on initial tmp_import_chunk INSERT", () => {
    expect(p0Migration).toMatch(
      /insert into tmp_import_chunk\s*\([^)]*external_lead_id[^)]*\)[\s\S]*format\('import:%s:%s',\s*p_batch_id,\s*r\.row_number\)/,
    );
  });

  it("replaces per-row assignment and attribution loops with set-based SQL", () => {
    expect(p0Migration).not.toMatch(/for\s+v_row\s+in/);
    expect(p0Migration).toContain(
      "hashtextextended('admissions-bulk-import:' || p_institution_id::text, 0)",
    );
    expect(p0Migration).toContain("pg_advisory_xact_lock(hashtextextended(p_batch_id::text, 0))");
    expect(p0Migration).toContain("v_numbers[o.ord]");
    expect(p0Migration).not.toContain("admissions_resolve_intake_assignee");
    expect(p0Migration).not.toContain("admissions_intake_assign_lead_once");
    expect(p0Migration).toContain("tmp_open_leads_by_mobile");
    expect(p0Migration).toContain("v_strategy = 'FIXED_STAFF'");
    expect(p0Migration).toContain("v_strategy = 'COUNSELLOR_COLUMN'");
    expect(p0Migration).toMatch(
      /insert into public\.admission_lead_source_attributions[\s\S]*on conflict \(lead_id, source_id\) do update/,
    );
    expect(p0Migration).toContain("insert into public.admission_lead_duplicate_submissions");
    expect(p0Migration).toContain("Within-chunk duplicates have no existing CRM lead yet");
  });

  it("preserves intake receipts for accepted and duplicate rows", () => {
    expect(p0Migration).toContain("insert into public.admission_integration_intake_events");
    expect(p0Migration).toMatch(
      /on conflict \(institution_id,\s*provider,\s*idempotency_key\)\s+do nothing/,
    );
    expect(p0Migration).toMatch(/result[\s\S]*'CREATED'[\s\S]*outcome = 'ACCEPTED'/);
    expect(p0Migration).toMatch(/result[\s\S]*'DUPLICATE'[\s\S]*outcome = 'DUPLICATE'/);
  });

  it("keeps service_role-only EXECUTE grants on replaced RPCs", () => {
    expect(p0Migration).toMatch(
      /grant execute on function public\.admissions_bulk_import_process_valid_chunk[\s\S]*service_role/,
    );
    expect(p0Migration).toMatch(
      /grant execute on function public\.admissions_allocate_lead_numbers[\s\S]*service_role/,
    );
  });
});

describe("lead import chunk wiring", () => {
  it("calls the set-based RPC with chunk size 2000 (max 5000)", () => {
    expect(chunks).toContain("LEAD_IMPORT_CHUNK_SIZE = 2000");
    expect(chunks).toContain("admissions_bulk_import_process_valid_chunk");
    expect(chunks).toContain("p_limit: limit");
    expect(chunks).toMatch(/5000/);
    // Row intake is only a fallback when the set-based RPC returns no progress.
    expect(chunks).toContain("processValidRowsFallback");
    expect(chunks).toContain(
      "Row-by-row intake used when the set-based chunk RPC is missing or returns no progress.",
    );
    expect(chunks).toContain("processAdmissionLeadIntake");
  });

  it("raises parse limits for enterprise imports while preserving default module limits", () => {
    expect(parseFile).toContain("IMPORT_FILE_MAX_BYTES");
    expect(parseFile).toContain("IMPORT_FILE_MAX_ROWS");
    const limits = read("src/lib/imports/import-file-limits.ts");
    expect(limits).toContain("8 * 1024 * 1024");
    expect(limits).toContain("5_000");
    expect(limits).toContain("ADMISSIONS_IMPORT_FILE_MAX_BYTES = 25 * 1024 * 1024");
    expect(limits).toContain("ADMISSIONS_IMPORT_FILE_MAX_ROWS = 20_000");
    expect(limits).toContain("ADMISSIONS_IMPORT_STAGING_BUCKET");
  });

  it("optimizes get_admission_lead_import_page with explicit scope checks and provisions staging bucket", () => {
    const hotfixMigration = read(
      "supabase/migrations/20261203190000_admissions_bulk_import_page_rpc_and_staging_bucket.sql",
    );
    expect(hotfixMigration).toContain("create or replace function public.get_admission_lead_import_page");
    expect(hotfixMigration).toContain("security definer");
    expect(hotfixMigration).toContain("public.current_app_user_is_active()");
    expect(hotfixMigration).toContain("public.is_admissions_lead_ops_manager()");
    expect(hotfixMigration).toContain("public.operational_scope_visible(b.scope_id)");
    expect(hotfixMigration).toContain("v_allowed_scopes");
    expect(hotfixMigration).toContain("grant execute on function public.get_admission_lead_import_page");
    expect(hotfixMigration).toContain("'admissions-lead-import-staging'");
    expect(hotfixMigration).toContain("26214400");
  });
});
