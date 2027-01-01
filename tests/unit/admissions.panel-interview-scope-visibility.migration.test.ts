import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261123120000_panel_assigned_interview_scope_visibility.sql",
);

describe("panel assigned interview scope visibility migration", () => {
  it("keeps operational scope as the default gate", () => {
    expect(migration).toContain("operational_scope_visible(scope_id)");
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
  });

  it("adds assignment-scoped exceptions for interview, application, and applicant", () => {
    expect(migration).toContain("is_assigned_interview_panel_member(id)");
    expect(migration).toContain("is_assigned_panel_for_application");
    expect(migration).toContain("is_assigned_panel_for_applicant");
    expect(migration).toContain("admission_interviews_scope_guard");
    expect(migration).toContain("admission_applications_scope_guard");
    expect(migration).toContain("admission_applicants_scope_guard");
  });

  it("does not grant blanket data_scope_membership or CRM browse", () => {
    expect(migration).not.toMatch(/insert into public\.data_scope_memberships/i);
    expect(migration).not.toContain("is_admissions_applications_reader()");
  });

  it("restores service_role grants on interview tables", () => {
    expect(migration).toMatch(
      /grant select, insert, update on table public\.admission_interviews to service_role/i,
    );
    expect(migration).toMatch(
      /grant select, insert, update on table public\.admission_interview_panel_assignments to service_role/i,
    );
  });
});
