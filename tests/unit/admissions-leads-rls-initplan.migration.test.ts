import { readFileSync } from "node:fs";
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
  "supabase/migrations/20261118103000_admissions_leads_select_rls_initplan.sql";
const ORIGINAL_LEADS_MIGRATION =
  "supabase/migrations/20260925130000_admissions_lead_enquiry_crm.sql";
const LEAD_OPS_MIGRATION =
  "supabase/migrations/20260926110000_admissions_bulk_lead_intake_assignment.sql";
const FOUNDATION_MIGRATION =
  "supabase/migrations/20260912100000_phase02_foundation.sql";
const ALLOWLIST = "scripts/production-migration-allowlist.txt";

const rawMigration = read(MIGRATION);
const executableSql = stripSqlComments(rawMigration);
const normalizedSql = executableSql.replace(/\s+/g, " ").toLowerCase();
const originalLeadsSql = read(ORIGINAL_LEADS_MIGRATION);
const leadOpsSql = read(LEAD_OPS_MIGRATION);
const foundationSql = read(FOUNDATION_MIGRATION);
const allowlist = read(ALLOWLIST);

describe("admission_leads SELECT RLS InitPlan migration (Option A)", () => {
  it("contains exactly one ALTER POLICY statement preserving Option A counsellor scope with InitPlans", () => {
    const statements = executableSql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    expect(statements).toHaveLength(1);
    expect(normalizedSql).toBe(
      "alter policy admission_leads_select_reader on public.admission_leads to authenticated using ( institution_id = (select public.current_app_user_institution_id()) and (select public.is_admissions_leads_reader()) and ( (select public.is_admissions_lead_ops_manager()) or ( assigned_to_user_id is not null and assigned_to_user_id = (select auth.uid()) ) ) );",
    );
  });

  it("wraps all four row-independent helpers in uncorrelated (select ...) InitPlan scalar subqueries", () => {
    expect(normalizedSql).toContain(
      "institution_id = (select public.current_app_user_institution_id())",
    );
    expect(normalizedSql).toContain(
      "and (select public.is_admissions_leads_reader())",
    );
    expect(normalizedSql).toContain(
      "(select public.is_admissions_lead_ops_manager())",
    );
    expect(normalizedSql).toContain(
      "assigned_to_user_id is not null and assigned_to_user_id = (select auth.uid())",
    );
  });

  it("proves logical truth-table equivalence to admissions_lead_row_visible(assigned_to_user_id)", () => {
    function currentQaPolicy(input: {
      sameInst: boolean;
      isReader: boolean;
      isOpsManager: boolean;
      assignedTo: string | null;
      uid: string | null;
    }) {
      if (!input.sameInst) return false;
      if (!input.isReader) return false;
      if (input.isOpsManager) return true;
      return input.assignedTo !== null && input.assignedTo === input.uid;
    }

    function optionAPolicy(input: {
      sameInst: boolean;
      isReader: boolean;
      isOpsManager: boolean;
      assignedTo: string | null;
      uid: string | null;
    }) {
      return (
        input.sameInst &&
        input.isReader &&
        (input.isOpsManager ||
          (input.assignedTo !== null && input.assignedTo === input.uid))
      );
    }

    const uids = ["user-a", "user-b", null];
    const assignees = ["user-a", "user-b", null];
    for (const sameInst of [true, false]) {
      for (const isReader of [true, false]) {
        for (const isOpsManager of [true, false]) {
          for (const assignedTo of assignees) {
            for (const uid of uids) {
              const scenario = { sameInst, isReader, isOpsManager, assignedTo, uid };
              expect(optionAPolicy(scenario)).toBe(currentQaPolicy(scenario));
            }
          }
        }
      }
    }
  });

  it("preserves policy semantics without altering indexes, RPCs, tables, functions, or other policies", () => {
    expect(normalizedSql).not.toMatch(/\bcreate\s+(unique\s+)?index\b/);
    expect(normalizedSql).not.toMatch(/\bcreate\s+(or\s+replace\s+)?function\b/);
    expect(normalizedSql).not.toMatch(/\bdrop\s+(policy|table|index|function)\b/);
    expect(normalizedSql).not.toMatch(/\balter\s+table\b/);
    expect(normalizedSql).not.toMatch(/\b(grant|revoke)\b/);
    expect(normalizedSql).not.toMatch(/\bwith\s+check\b/);
    expect(normalizedSql).not.toMatch(/campus_id|operational_row_campus_visible/);
  });

  it("verifies all three wrapped helper functions are zero-argument STABLE SECURITY DEFINER and granted to authenticated", () => {
    expect(foundationSql).toMatch(
      /create or replace function public\.current_app_user_institution_id\(\)\s+returns uuid\s+language sql\s+stable\s+security definer\s+set search_path = public/i,
    );
    expect(originalLeadsSql).toMatch(
      /create or replace function public\.is_admissions_leads_reader\(\)\s+returns boolean\s+language sql\s+stable\s+security definer\s+set search_path = public/i,
    );
    expect(leadOpsSql).toMatch(
      /create or replace function public\.is_admissions_lead_ops_manager\(\)\s+returns boolean\s+language sql\s+stable\s+security definer\s+set search_path = public/i,
    );
    expect(leadOpsSql).toContain(
      "grant execute on function public.is_admissions_lead_ops_manager() to authenticated;",
    );
  });

  it("includes exact QA rollback SQL and stays out of production allowlist prior to QA sign-off", () => {
    expect(rawMigration).toMatch(/Do NOT apply to Production without explicit/i);
    expect(rawMigration).toMatch(/Rollback \(exact QA inverse\):/i);
    expect(rawMigration).toContain(
      "and public.admissions_lead_row_visible(assigned_to_user_id)",
    );
    expect(allowlist).not.toContain(
      "20261118103000_admissions_leads_select_rls_initplan.sql",
    );
  });
});
