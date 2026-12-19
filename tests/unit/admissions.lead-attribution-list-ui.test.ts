import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function read(rel: string) {
  return readFileSync(join(root, rel), "utf8");
}

describe("lead attribution list + filters wiring", () => {
  it("list select joins creator and primary source without N+1 helpers", () => {
    const leads = read("src/server/services/admissions/leads.ts");
    expect(leads).toContain("created_by_user:users!admission_leads_created_by_fkey");
    expect(leads).toContain("admission_lead_sources!admission_leads_primary_source_fkey");
    expect(leads).toContain("enrichLeadContributionAttribution");
    expect(leads).toContain("createdByUserIds");
    expect(leads).toContain("creationMethodValues");
    expect(leads).toContain("importPreset");
  });

  it("set-based import stamps created_by from batch uploader in SQL (not per-row PostgREST)", () => {
    const chunks = read("src/server/services/admissions/lead-import-chunks.ts");
    const bulkSql = read(
      "supabase/migrations/20261201121000_admissions_bulk_lead_import_setbased.sql",
    );
    expect(chunks).toContain("admissions_bulk_import_process_valid_chunk");
    expect(chunks).toContain("uploadedByUserId: batch.uploaded_by ?? batch.confirmed_by ?? null");
    expect(bulkSql).toContain("v_uploaded_by := v_batch.uploaded_by");
    expect(bulkSql).toMatch(/insert into public\.admission_leads[\s\S]*created_by[\s\S]*v_uploaded_by/);
    expect(bulkSql).toContain("external_provider");
    expect(bulkSql).toContain("MANUAL_IMPORT");
  });

  it("leads workspace surfaces Added by and Source", () => {
    const workspace = read("src/components/admissions/leads-workspace.tsx");
    const presentation = read("src/lib/admissions/lead-list-presentation.ts");
    expect(workspace).toContain("Added by");
    expect(workspace).toContain("Source:");
    expect(workspace).toContain("leadListSourceName");
    expect(workspace).toContain("added_by_label");
    expect(workspace).toContain("createdByUserId");
    expect(workspace).toContain("creationMethod");
    expect(presentation).toContain("ISSM Website");
    expect(presentation).toContain("Manual Entry");
  });

  it("filter panel exposes contributor, vendor, and method (dates live on date bar)", () => {
    const panel = read("src/components/admissions/leads-filter-panel.tsx");
    expect(panel).toContain("Added / uploaded by");
    expect(panel).toContain("Creation method");
    expect(panel).not.toContain("Import date");
    expect(panel).not.toContain("Created date");
    expect(panel).not.toContain("Last activity date");
    expect(panel).not.toContain("Next follow-up date");
    expect(panel).toContain('label="Vendor"');
  });

  it("lead report export includes attribution columns", () => {
    const reporting = read("src/server/services/admissions/reporting/index.ts");
    expect(reporting).toContain('label: "Added / Uploaded By"');
    expect(reporting).toContain('label: "Vendor Name"');
    expect(reporting).toContain('label: "Creation Method"');
    expect(reporting).toContain('label: "Import Batch ID"');
  });

  it("backfill migration is idempotent and null-only", () => {
    const sql = read(
      "supabase/migrations/20261130153000_admissions_lead_created_by_import_backfill.sql",
    );
    expect(sql).toContain("created_by is null");
    expect(sql).toContain("uploaded_by");
    expect(sql).not.toMatch(/truncate|drop table|disable row level security/i);
  });
});
