import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  "supabase/migrations/20261201102955_admission_leads_select_initplan_reliability.sql",
  "utf8",
).replace(/--[^\n]*/g, "");

describe("Lead SELECT policy performance and authorization boundary", () => {
  it("evaluates all row-independent authorization inputs as scalar subqueries", () => {
    for (const helper of ["current_app_user_institution_id", "is_admissions_leads_reader", "is_admissions_lead_ops_manager"]) {
      expect(sql).toContain(`(SELECT public.${helper}())`);
    }
    expect(sql).toContain("(SELECT auth.uid())");
    expect(sql).toMatch(/ELSE\s*\(\s*assigned_to_user_id IS NOT NULL\s*AND assigned_to_user_id = \(SELECT auth.uid\(\)\)/);
  });
  it("changes only the SELECT policy and refuses unreviewed policy/helper drift", () => {
    expect(sql.match(/ALTER POLICY/g)).toHaveLength(1);
    expect(sql).toContain("md5(pg_get_functiondef(");
    expect(sql).toContain("md5(qual) IN");
    expect(sql).not.toMatch(/CREATE (?:OR REPLACE )?FUNCTION|CREATE INDEX|DISABLE ROW LEVEL|GRANT|WITH CHECK|ELSE true/i);
    expect(sql).toContain("SET LOCAL lock_timeout = '2s'");
  });
});
