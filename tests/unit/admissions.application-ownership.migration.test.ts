import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261207120000_admissions_application_ownership_isolation.sql",
);
const hardening = read(
  "supabase/migrations/20261207180000_admissions_ownership_admin_assignee_hardening.sql",
);
const leadSelectFix = read(
  "supabase/migrations/20261207183000_admissions_lead_select_portfolio_admin_only.sql",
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

  it("adds a forward hardening migration for admin/assignee-only portfolios and applicants", () => {
    expect(hardening).toContain("is_admissions_portfolio_admin");
    expect(hardening).toContain("admissions_applicant_row_visible");
    expect(hardening).toContain("admission_applicants_select_reader");
    expect(hardening).toContain("admissions_guard_application_owner_mutation");
    expect(hardening).toContain("admissions.allow_application_owner_change");
    expect(hardening).toContain(
      "No Manager/Reviewer institution-wide portfolio browse",
    );
    expect(hardening).toMatch(
      /admissions_application_row_visible[\s\S]*is_admissions_portfolio_admin\(\)[\s\S]*ELSE p_assigned_to_user_id = \(SELECT auth\.uid\(\)\)/,
    );
  });

  it("ships a forward lead SELECT correction without rewriting applied migrations", () => {
    expect(leadSelectFix).toContain("admission_leads_select_reader");
    expect(leadSelectFix).toContain("admissions_lead_row_visible(assigned_to_user_id)");
    expect(leadSelectFix).not.toContain("is_admissions_lead_ops_manager");
  });
});
