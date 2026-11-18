import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function stripSqlComments(sql: string) {
  return sql
    .replace(/--[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim();
}

const MIGRATION =
  "supabase/migrations/20261118180000_prod_admissions_leads_select_rls_initplan.sql";
const QA_OPTION_A_MIGRATION =
  "supabase/migrations/20261118103000_admissions_leads_select_rls_initplan.sql";
const ORIGINAL_LEADS_MIGRATION =
  "supabase/migrations/20260925130000_admissions_lead_enquiry_crm.sql";
const FOUNDATION_MIGRATION =
  "supabase/migrations/20260912100000_phase02_foundation.sql";
const ALLOWLIST = "scripts/production-migration-allowlist.txt";

const rawMigration = read(MIGRATION);
const executableSql = stripSqlComments(rawMigration);
const normalizedSql = executableSql.replace(/\s+/g, " ").toLowerCase();
const originalLeadsSql = read(ORIGINAL_LEADS_MIGRATION);
const foundationSql = read(FOUNDATION_MIGRATION);
const allowlist = read(ALLOWLIST);

describe("Production-compatible admission_leads SELECT RLS 2-InitPlan migration", () => {
  it("contains exactly one ALTER POLICY preserving Production institution-wide reader semantics", () => {
    const statements = executableSql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    expect(statements).toHaveLength(1);
    expect(normalizedSql).toBe(
      "alter policy admission_leads_select_reader on public.admission_leads to authenticated using ( institution_id = (select public.current_app_user_institution_id()) and (select public.is_admissions_leads_reader()) );",
    );
  });

  it("does not silently narrow Production Counsellors or mix in QA-only Option A migration 20261118103000", () => {
    expect(normalizedSql).not.toMatch(/assigned_to_user_id/);
    expect(normalizedSql).not.toMatch(/is_admissions_lead_ops_manager/);
    expect(normalizedSql).not.toMatch(/admissions_lead_row_visible/);
    expect(existsSync(path.resolve(process.cwd(), QA_OPTION_A_MIGRATION))).toBe(false);
  });

  it("preserves exact policy semantics without altering indexes, RPCs, tables, functions, or other policies", () => {
    expect(normalizedSql).not.toMatch(/\bcreate\s+(unique\s+)?index\b/);
    expect(normalizedSql).not.toMatch(/\bcreate\s+(or\s+replace\s+)?function\b/);
    expect(normalizedSql).not.toMatch(/\bdrop\s+(policy|table|index|function)\b/);
    expect(normalizedSql).not.toMatch(/\balter\s+table\b/);
    expect(normalizedSql).not.toMatch(/\b(grant|revoke)\b/);
    expect(normalizedSql).not.toMatch(/\bwith\s+check\b/);
    expect(normalizedSql).not.toMatch(/campus_id|operational_row_campus_visible/);
  });

  it("verifies both wrapped helpers are zero-arg STABLE SECURITY DEFINER matching live Production", () => {
    expect(foundationSql).toMatch(
      /create or replace function public\.current_app_user_institution_id\(\)\s+returns uuid\s+language sql\s+stable\s+security definer\s+set search_path = public/i,
    );
    expect(originalLeadsSql).toMatch(
      /create or replace function public\.is_admissions_leads_reader\(\)\s+returns boolean\s+language sql\s+stable\s+security definer\s+set search_path = public/i,
    );
  });

  it("includes exact Production rollback SQL and is present in production allowlist after explicit approval", () => {
    expect(rawMigration).toMatch(/Do NOT apply to Production without explicit approval/i);
    expect(rawMigration).toMatch(/Rollback \(exact Production inverse\):/i);
    const refreshedAllowlist = read(ALLOWLIST);
    expect(refreshedAllowlist).toContain(
      "20261118180000_prod_admissions_leads_select_rls_initplan.sql",
    );
    expect(refreshedAllowlist).not.toContain(
      "20261118103000_admissions_leads_select_rls_initplan.sql",
    );
  });
});
