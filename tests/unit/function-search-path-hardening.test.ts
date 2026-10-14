import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20261014120000_function_search_path_hardening.sql"),
  "utf8",
);

const alters = [
  "public.academic_attendance_entries_enforce_lock()",
  "public.academic_attendance_sessions_protect_submitted()",
  "public.academic_documents_storage_institution_id(text)",
  "public.academic_documents_storage_owner_profile_id(text)",
  "public.academic_documents_storage_owner_type(text)",
  "public.academics_admission_handover_workspace_status(text, boolean, text, text)",
  "public.admissions_canonical_mobile(text)",
  "public.admissions_storage_object_institution_id(text)",
  "public.assert_subject_syllabus_same_institution()",
  "public.placement_documents_storage_institution_id(text)",
  "public.placement_documents_storage_path_is_jd(text)",
  "public.placement_documents_storage_path_is_offer_letter(text)",
];

describe("function search path hardening", () => {
  it("sets public search_path with alter function only", () => {
    const statements = migration.match(/^alter function /gm) ?? [];
    expect(statements).toHaveLength(alters.length);
    for (const signature of alters) {
      expect(migration).toContain(`alter function ${signature}`);
    }
    expect(migration.match(/set search_path = public/g)).toHaveLength(alters.length);
    expect(migration.toLowerCase()).not.toContain("create or replace");
    expect(migration.toLowerCase()).not.toContain("security definer");
    expect(migration.toLowerCase()).not.toContain("grant ");
    expect(migration.toLowerCase()).not.toContain("revoke ");
    expect(migration.toLowerCase()).not.toContain("policy");
    expect(migration.toLowerCase()).not.toContain("search_path = public,");
    expect(migration).not.toContain("academics_confirmed_intake_workspace_status");
    const intake = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261013190000_academics_intake_list_detail_fix.sql"),
      "utf8",
    );
    const start = intake.indexOf("function public.academics_confirmed_intake_workspace_status(");
    const body = intake.slice(start, intake.indexOf("$$;", start));
    expect(body).toContain("set search_path = public");
    expect(body).not.toContain("security definer");
  });
});
