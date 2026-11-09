import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261101140000_admissions_institution_wide_operational_visibility.sql",
);
const confirmService = read("src/server/services/admissions/admission-confirmations.ts");
const campusScope = read(
  "supabase/migrations/20261013120000_campus_admissions_academic_scope.sql",
);

describe("admissions institution-wide RLS migration", () => {
  it("introduces admissions_operational_row_visible without replacing academics campus helper", () => {
    expect(migration).toContain("admissions_operational_row_visible");
    expect(migration).toContain("is_admissions_active_staff()");
    expect(migration).toContain("admission_applications_select_reader");
    expect(migration).toContain("admission_confirmations_select_reader");
    expect(migration).toContain("admissions_application_visible_to_current_user");
    expect(migration).toMatch(
      /admissions_application_visible_to_current_user[\s\S]*admissions_operational_row_visible/,
    );
    expect(campusScope).toContain("operational_row_campus_visible");
    expect(migration).not.toContain(
      "create or replace function public.operational_row_campus_visible",
    );
  });

  it("never stamps actor campus and resolves destination campus from mapping", () => {
    expect(migration).toContain("admissions_resolve_destination_campus");
    expect(migration).toContain("Never uses actor campus");
    expect(migration).not.toMatch(
      /admission_confirmations_require_application_campus[\s\S]*CAMPUS_FORBIDDEN/,
    );
    expect(confirmService).not.toContain("resolveActorCampusId");
    expect(confirmService).toContain("admissions_resolve_destination_campus");
    expect(confirmService).toContain(
      "Select and confirm the awarding university before confirming admission.",
    );
  });

  it("allows null campus and deferred university at application create", () => {
    expect(migration).toContain("create or replace function public.create_admission_application");
    expect(migration).toMatch(
      /create_admission_application\([\s\S]*p_campus_id uuid[\s\S]*if p_campus_id is not null/,
    );
    expect(migration).not.toMatch(
      /create_admission_application\([\s\S]*p_campus_id uuid[\s\S]*if p_campus_id is null then\s+raise exception 'CAMPUS_REQUIRED'/,
    );
    expect(migration).toMatch(
      /create_admission_application\(\s*p_applicant_id uuid,\s*p_admission_program_offering_id uuid,\s*p_awarding_university_id uuid default null\s*\)[\s\S]*null\s*\)/,
    );
  });

  it("keeps institution isolation predicates on admissions policies", () => {
    expect(migration).toContain(
      "institution_id = public.current_app_user_institution_id()",
    );
    expect(migration).toContain("is_admissions_applications_reader()");
    expect(migration).toContain("is_admissions_confirmation_manager()");
  });
});
