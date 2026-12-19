import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = path.resolve(
  process.cwd(),
  "supabase/migrations/20261201120000_admissions_unassigned_visibility_admin_only.sql",
);

describe("admissions unassigned visibility admin-only migration", () => {
  const sql = readFileSync(migrationPath, "utf8").replace(/\r\n/g, "\n");

  it("adds an Admin-only unassigned viewer helper (excludes MANAGER)", () => {
    expect(sql).toContain("is_admissions_unassigned_lead_viewer");
    expect(sql).toContain("m.role_code = 'ADMISSIONS_ADMIN'");
    expect(sql).not.toMatch(
      /is_admissions_unassigned_lead_viewer[\s\S]*ADMISSIONS_MANAGER/,
    );
  });

  it("restores fail-closed unassigned visibility without ELSE true", () => {
    expect(sql).toContain("WHEN p_assigned_to_user_id IS NULL THEN");
    expect(sql).toContain("(SELECT public.is_admissions_unassigned_lead_viewer())");
    expect(sql).not.toMatch(/ELSE\s+true/i);
  });

  it("forces UNASSIGNED KPI to zero for non-admin viewers", () => {
    expect(sql).toContain("v_can_view_unassigned := public.is_admissions_unassigned_lead_viewer()");
    expect(sql).toContain("WHEN v_counsellor_scoped OR NOT v_can_view_unassigned THEN 0");
  });

  it("keeps InitPlan wrapping on admissions_lead_row_visible helpers", () => {
    expect(sql).toContain("(SELECT public.is_admissions_leads_reader())");
    expect(sql).toContain("(SELECT public.is_admissions_lead_ops_manager())");
    expect(sql).toContain("(SELECT auth.uid())");
  });
});
