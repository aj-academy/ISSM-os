import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261207120000_admissions_application_ownership_isolation.sql",
);
const rollback = read(
  "scripts/qa/rollback-20261207120000_admissions_application_ownership_isolation.sql",
);

describe("admissions application ownership isolation migration", () => {
  it("adds assigned_to_user_id and backfills from converted leads", () => {
    expect(migration).toContain("ADD COLUMN IF NOT EXISTS assigned_to_user_id uuid");
    expect(migration).toContain("converted_application_id = app.id");
    expect(migration).toContain("lead.assigned_to_user_id IS NOT NULL");
  });

  it("defines ownership visibility helpers mirroring lead isolation", () => {
    expect(migration).toContain("is_admissions_unassigned_application_viewer");
    expect(migration).toContain("admissions_application_row_visible");
    expect(migration).toContain("role_code = 'COUNSELLOR'");
    expect(migration).toContain("is_admissions_unassigned_lead_viewer()");
    expect(migration).toContain("is_admissions_lead_ops_manager()");
  });

  it("tightens application SELECT/UPDATE and preserves panel exceptions", () => {
    expect(migration).toContain("admission_applications_select_reader");
    expect(migration).toContain("admissions_application_row_visible(assigned_to_user_id)");
    expect(migration).toContain("is_assigned_panel_for_application");
    expect(migration).toContain("admissions_application_visible_to_current_user");
  });

  it("keeps ownership synced on lead reassignment and conversion", () => {
    expect(migration).toContain("admissions_sync_application_owner_from_lead");
    expect(migration).toContain("admissions_leads_sync_application_owner");
    expect(migration).toContain("assigned_to_user_id = v_lead.assigned_to_user_id");
    expect(migration).toContain("admissions_assign_application_owner");
  });

  it("ships a non-destructive QA rollback script", () => {
    expect(rollback).toContain("DROP TRIGGER IF EXISTS admissions_leads_sync_application_owner");
    expect(rollback).toContain("assigned_to_user_id is retained");
    expect(rollback).not.toMatch(/DROP COLUMN.*assigned_to_user_id/i);
  });
});
