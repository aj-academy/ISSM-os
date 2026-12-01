import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261201121000_admissions_bulk_lead_import_setbased.sql",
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

describe("lead import chunk wiring", () => {
  it("calls the set-based RPC with chunk size 2000 (max 5000)", () => {
    expect(chunks).toContain("LEAD_IMPORT_CHUNK_SIZE = 2000");
    expect(chunks).toContain("admissions_bulk_import_process_valid_chunk");
    expect(chunks).toContain("p_limit: limit");
    expect(chunks).toMatch(/5000/);
    expect(chunks).not.toContain("processAdmissionLeadIntake");
    expect(chunks).not.toContain("processRow");
  });

  it("raises parse limits for enterprise imports", () => {
    expect(parseFile).toContain("25 * 1024 * 1024");
    expect(parseFile).toContain("50_000");
  });
});