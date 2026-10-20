import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20261014200000_faculty_profile_directory_campus_isolation.sql",
  ),
  "utf8",
);

const campusPolicy = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20261014190000_module_admin_downward_campus.sql",
  ),
  "utf8",
);

function policyBody(sql: string, name: string) {
  const marker = `policy ${name}`;
  const start = sql.indexOf(marker);
  if (start < 0) throw new Error(`Missing policy ${name}`);
  const next = sql.indexOf("drop policy", start + marker.length);
  const comment = sql.indexOf("comment on policy", start + marker.length);
  const end = [next, comment].filter((index) => index >= 0).sort((a, b) => a - b)[0];
  return sql.slice(start, end ?? undefined);
}

describe("faculty directory campus isolation", () => {
  it("limits the broad select policy to the owner and Global Super Admin", () => {
    const select = policyBody(migration, "faculty_profiles_select_own_or_super_admin");
    expect(select).toContain("user_id = auth.uid()");
    expect(select).toContain("public.is_global_super_admin()");
    expect(select).not.toContain("is_academic_admin()");
    expect(select).not.toContain("is_super_admin()");
  });

  it("limits the broad write policy to Global Super Admin", () => {
    const write = policyBody(migration, "faculty_profiles_write_super_admin");
    expect(write).toContain("public.is_global_super_admin()");
    expect(write).not.toContain("is_academic_admin()");
    expect(write).not.toContain("for select");
  });

  it("keeps module-admin faculty reads on the active campus grant", () => {
    const campus = policyBody(campusPolicy, "faculty_profiles_select_academic_admin_campus");
    expect(campus).toContain("public.is_academic_admin()");
    expect(campus).toContain("not public.is_global_super_admin()");
    expect(campus).toContain("user_campus_access");
    expect(campus).toContain("public.current_app_user_campus_id()");
    expect(migration).not.toContain("drop policy if exists faculty_profiles_select_academic_admin_campus");
    expect(migration).not.toMatch(/add column/i);
  });

  it("keeps Teaching Assignments options on the requested campus", () => {
    const mapping = campusPolicy.slice(campusPolicy.indexOf("list_faculty_mapping_options(p_campus_id uuid)"));
    expect(mapping).toContain("public.current_app_user_has_campus_access(p_campus_id)");
    expect(mapping).toContain("access_row.campus_id = p_campus_id");
  });
});
