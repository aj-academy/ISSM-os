import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");

describe("count_admission_leads_created_in_range — SQL security & migration contracts", () => {
  const migrationPath = resolve(
    root,
    "supabase/migrations/20261201043000_dashboard_lead_count_in_range_rpc.sql",
  );
  const sql = readFileSync(migrationPath, "utf8").replace(/\r\n/g, "\n");

  it("enforces SECURITY DEFINER with safe search_path and explicit authenticated-only grants", () => {
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path = public");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.count_admission_leads_created_in_range(uuid, timestamptz, timestamptz, uuid)\n  FROM PUBLIC, anon, service_role;",
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.count_admission_leads_created_in_range(uuid, timestamptz, timestamptz, uuid)\n  TO authenticated;",
    );
  });

  it("denies unauthenticated, non-admissions, and cross-institution callers with 42501", () => {
    expect(sql).toContain("v_uid uuid := auth.uid();");
    expect(sql).toContain("IF v_uid IS NULL OR NOT public.is_admissions_leads_reader() THEN");
    expect(sql).toContain("v_institution_id := public.current_app_user_institution_id();");
    expect(sql).toContain(
      "IF p_institution_id IS NULL OR p_institution_id IS DISTINCT FROM v_institution_id THEN",
    );
    expect(sql).toContain("USING ERRCODE = '42501'");
  });

  it("enforces counsellor portfolio isolation, denies unauthorized assignee spoofing, and enforces scope/archive filters", () => {
    expect(sql).toContain("v_is_lead_ops := public.is_admissions_lead_ops_manager();");
    expect(sql).toContain(
      "IF p_assigned_to_user_id IS NOT NULL AND p_assigned_to_user_id IS DISTINCT FROM v_uid THEN",
    );
    expect(sql).toContain("v_assignee := v_uid;");
    expect(sql).toContain("AND l.deleted_at IS NULL");
    expect(sql).toContain("AND l.created_at >= p_from");
    expect(sql).toContain("AND l.created_at <= p_to");
    expect(sql).toContain("AND public.operational_scope_visible(l.scope_id)");
    expect(sql).toContain("IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN");
    expect(sql).toContain("USING ERRCODE = '22023'");
  });
});
