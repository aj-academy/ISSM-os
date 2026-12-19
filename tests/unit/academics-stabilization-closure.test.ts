import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function readSource(relPath: string) {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Academics final release migration package", () => {
  it("ships Production-safe P0 security function migration without QA fixtures", () => {
    const sql = readSource("supabase/migrations/20261212160000_academics_p0_security_functions.sql");
    expect(sql).toContain("create or replace function public.notification_assignment_recipients");
    expect(sql).toContain("create or replace function public.academic_attendance_can_staff_access_session");
    expect(sql).toContain("create or replace function public.academic_documents_coordinator_can_access_owner");
    expect(sql).toContain("P0_PREFLIGHT_MISSING_FUNCTIONS");
    expect(sql).not.toContain("20261211-0001-4000-8000-000000000001");
    expect(sql).not.toContain("QA approved dual-campus faculty benchmark");
    expect(sql).not.toContain("save_timetable_slot_with_faculty_assignment");
  });

  it("ships non-recursive Student own-enrolment scope guard migration", () => {
    const sql = readSource(
      "supabase/migrations/20261212161000_academics_student_own_enrolment_scope_guard.sql",
    );
    expect(sql).toContain("create or replace function public.student_can_select_own_enrolment");
    expect(sql).toContain("student_academic_enrolments_scope_guard_select");
    expect(sql).toContain("student_academic_enrolments_scope_guard_insert");
    expect(sql).toContain("operational_scope_visible");
    expect(sql).not.toContain("d07dacda-7652-44d6-bcb8-7f02320db5dc");
    expect(sql).not.toContain("05075f02-b8f7-4775-81fb-e0adf9ae2177");
  });

  it("ships Document Compliance ensure migration without QA identities", () => {
    const sql = readSource(
      "supabase/migrations/20261212162000_academics_document_compliance_ensure.sql",
    );
    expect(sql).toContain("ACADEMICS_DOCUMENT_COMPLIANCE_ENSURE_ABORT");
    expect(sql).toContain("academic_documents_storage_can_access");
    expect(sql).toContain("academic_document_submissions");
    expect(sql).toContain("academic_document_submissions_scope_guard");
    expect(sql).toContain("operational_scope_visible");
    expect(sql).toContain("20261023090000");
    expect(sql).toContain("5abb0f0f632e4961ed8a851200ac22fa");
    expect(sql.toLowerCase()).not.toContain(
      "create or replace function public.academic_documents_storage_can_access",
    );
    expect(sql).not.toContain("20261211-0002-4000-8000-000000000002");
    expect(sql).not.toContain("insert into public.data_scope_memberships");
  });

  it("keeps QA benchmark fixture forward SQL outside supabase/migrations", () => {
    const migrationsDir = path.join(process.cwd(), "supabase/migrations");
    const names = fs.readdirSync(migrationsDir);
    for (const name of names) {
      if (!name.endsWith(".sql")) continue;
      const body = fs.readFileSync(path.join(migrationsDir, name), "utf8");
      expect(body).not.toContain("20261211-0001-4000-8000-000000000001");
      expect(body).not.toContain("QA_BENCHMARK_TEST_SCOPE_AND_FACULTY_GRANTED");
    }
  });
});
